import { NextResponse } from 'next/server';
import { v2 as cloudinary } from 'cloudinary';

export const runtime = 'nodejs';

const cloudinaryConfigured = Boolean(process.env.CLOUDINARY_URL);
const folder = process.env.CLOUDINARY_FOLDER || 'memes';

if (cloudinaryConfigured) {
  cloudinary.config();
}

function notConfiguredResponse() {
  return NextResponse.json([], { status: 200 });
}

export async function GET() {
  if (!cloudinaryConfigured) {
    return notConfiguredResponse();
  }

  try {
    const { resources } = await cloudinary.api.resources({
      type: 'upload',
      prefix: folder,
      resource_type: 'image',
      max_results: 100,
      context: true,
      direction: 'desc',
    });

    const items = resources.map((resource: any) => ({
      filename: resource.public_id,
      url: resource.secure_url,
      created_at: resource.created_at ? new Date(resource.created_at).toISOString() : new Date().toISOString(),
      size_bytes: resource.bytes,
      original_name:
        resource.context?.custom?.original_name ?? resource.original_filename ?? null,
    }));

    return NextResponse.json(items);
  } catch (error) {
    console.error('[api/history] list error', error);
    const message = error instanceof Error ? error.message : 'Cloudinary list failed';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE() {
  if (!cloudinaryConfigured) {
    return NextResponse.json({ deleted: [] }, { status: 200 });
  }

  try {
    const result = await cloudinary.api.delete_resources_by_prefix(folder);
    return NextResponse.json(result);
  } catch (error) {
    console.error('[api/history] delete-all error', error);
    const message = error instanceof Error ? error.message : 'Cloudinary delete failed';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
