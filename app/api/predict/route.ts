import { NextResponse } from 'next/server';
import { GoogleAuth } from 'google-auth-library';
import { v2 as cloudinary } from 'cloudinary';

type VertexPrediction = {
  decision: unknown;
  per_model: unknown[];
  annotated_image?: string | null;
  image_mime_type?: string | null;
};

type VertexResponse = {
  predictions?: VertexPrediction[];
};

const projectId = process.env.GCP_PROJECT;
const location = process.env.GCP_LOCATION;
const endpointId = process.env.VERTEX_ENDPOINT_ID;
const vertexSaJson = process.env.VERTEX_SA_JSON;
const cloudinaryFolder = process.env.CLOUDINARY_FOLDER || 'memes';
const cloudinaryConfigured = Boolean(process.env.CLOUDINARY_URL);

if (cloudinaryConfigured) {
  cloudinary.config();
}

function ensureConfig(): void {
  if (!projectId) throw new Error('Missing GCP_PROJECT environment variable');
  if (!location) throw new Error('Missing GCP_LOCATION environment variable');
  if (!endpointId) throw new Error('Missing VERTEX_ENDPOINT_ID environment variable');
  if (!vertexSaJson) throw new Error('Missing VERTEX_SA_JSON environment variable');
}

function buildDataUrl(base64: string, mime: string | null | undefined): string {
  const contentType = mime && mime.length > 0 ? mime : 'image/png';
  return `data:${contentType};base64,${base64}`;
}

function approximateSizeBytes(base64: string): number {
  return Math.floor((base64.length * 3) / 4);
}

async function persistToCloudinary(
  base64: string,
  mime: string | null | undefined,
  originalName: string | null | undefined,
) {
  if (!cloudinaryConfigured) {
    return null;
  }

  try {
    const publicIdSuffix = originalName
      ? originalName.replace(/[^a-zA-Z0-9-_]+/g, '-').slice(0, 40)
      : 'prediction';
    const publicId = `${Date.now()}-${Math.random().toString(36).slice(2)}-${publicIdSuffix}`;

    const dataUri = buildDataUrl(base64, mime);
    const upload = await cloudinary.uploader.upload(dataUri, {
      folder: cloudinaryFolder,
      public_id: publicId,
      resource_type: 'image',
      context: originalName
        ? {
            custom: {
              original_name: originalName,
            },
          }
        : undefined,
      transformation: [{ fetch_format: 'auto', quality: 'auto' }],
    });

    return {
      filename: upload.public_id,
      url: upload.secure_url,
      created_at: upload.created_at ? new Date(upload.created_at).toISOString() : new Date().toISOString(),
      size_bytes: upload.bytes ?? approximateSizeBytes(base64),
      original_name: originalName ?? null,
    };
  } catch (error) {
    console.error('[api/predict] cloudinary upload error', error);
    return null;
  }
}

export async function POST(req: Request) {
  try {
    ensureConfig();
    const project = projectId!;
    const loc = location!;
    const endpoint = endpointId!;

    const payload = await req.json();
    if (!payload || !Array.isArray(payload.instances) || payload.instances.length === 0) {
      return NextResponse.json({ error: 'Payload must contain at least one instance.' }, { status: 400 });
    }

    const credentialsJson = Buffer.from(vertexSaJson!, 'base64').toString('utf-8');
    const credentials = JSON.parse(credentialsJson);
    const auth = new GoogleAuth({
      credentials,
      scopes: ['https://www.googleapis.com/auth/cloud-platform'],
    });
    const client = await auth.getClient();

    const url = `https://${loc}-aiplatform.googleapis.com/v1/projects/${project}/locations/${loc}/endpoints/${endpoint}:predict`;
    const vertexResponse = await client.request<VertexResponse>({
      url,
      method: 'POST',
      data: payload,
      headers: { 'Content-Type': 'application/json' },
    });

    const predictions = vertexResponse.data?.predictions ?? [];
    if (predictions.length === 0) {
      return NextResponse.json({ error: 'Vertex AI returned no predictions.' }, { status: 502 });
    }

    const first = predictions[0];
    const annotated = first.annotated_image ?? null;
    const mime = first.image_mime_type ?? null;
    const now = new Date().toISOString();
    const firstInstance = payload.instances?.[0] ?? {};
    const originalBase64: string | null = typeof firstInstance.image === 'string' ? firstInstance.image : null;
    const originalName: string | null = typeof firstInstance.original_name === 'string' ? firstInstance.original_name : null;
    const originalMime: string | null = typeof firstInstance.mime === 'string' ? firstInstance.mime : null;

    let imageEntry = null;
    if (annotated) {
      imageEntry =
        (await persistToCloudinary(annotated, mime, originalName)) ?? {
          filename: 'vertex-result.png',
          url: buildDataUrl(annotated, mime),
          created_at: now,
          size_bytes: approximateSizeBytes(annotated),
          original_name: originalName,
        };
    } else if (originalBase64) {
      imageEntry =
        (await persistToCloudinary(originalBase64, originalMime, originalName)) ?? {
          filename: 'vertex-upload.png',
          url: buildDataUrl(originalBase64, originalMime),
          created_at: now,
          size_bytes: approximateSizeBytes(originalBase64),
          original_name: originalName,
        };
    }

    return NextResponse.json({
      decision: first.decision,
      per_model: first.per_model,
      image: imageEntry,
    });
  } catch (error) {
    console.error('[api/predict] error', error);
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
