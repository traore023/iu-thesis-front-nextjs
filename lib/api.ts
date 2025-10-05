const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL?.replace(/\/$/, '') || '/api';

export type BoundingBox = {
  xmin: number;
  ymin: number;
  xmax: number;
  ymax: number;
};

export type Detection = {
  class_id: number;
  class_name: string;
  confidence: number;
  bbox: BoundingBox;
};

export type ModelPrediction = {
  model_name: string;
  top_detection: Detection | null;
  detections: Detection[];
};

export type ImageEntry = {
  filename: string;
  url: string;
  created_at: string;
  size_bytes: number;
  original_name: string | null;
};

export type VotingDecision = {
  final_class_id: number | null;
  final_class_name: string | null;
  confidence: number | null;
  max_confidence: number | null;
  agreement: number;
  votes: Record<string, number>;
  reason: string | null;
  fused_bbox: BoundingBox | null;
};

export type PredictionResponse = {
  decision: VotingDecision;
  per_model: ModelPrediction[];
  image: ImageEntry | null;
};

async function handleResponse<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const message = await response.text();
    throw new Error(message || `Request failed with status ${response.status}`);
  }
  if (response.status === 204) {
    return null as T;
  }
  return (await response.json()) as T;
}

async function fileToBase64(file: File): Promise<{ base64: string; mime: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error ?? new Error('Unable to read file.'));
    reader.onload = () => {
      const result = reader.result;
      if (typeof result !== 'string') {
        reject(new Error('Unexpected file reader result.'));
        return;
      }
      const [prefix, encoded] = result.split(',');
      const mimeMatch = prefix.match(/data:(.*);base64/);
      const mime = mimeMatch?.[1] ?? 'application/octet-stream';
      resolve({ base64: encoded, mime });
    };
    reader.readAsDataURL(file);
  });
}

export async function uploadImage(file: File): Promise<PredictionResponse> {
  const { base64, mime } = await fileToBase64(file);
  const payload = {
    instances: [
      {
        image: base64,
        original_name: file.name,
        mime,
      },
    ],
  };

  const response = await fetch(`${API_BASE_URL}/predict`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    cache: 'no-store',
  });
  return handleResponse<PredictionResponse>(response);
}

export async function fetchHistory(): Promise<ImageEntry[]> {
  const response = await fetch(`${API_BASE_URL}/history`, {
    cache: 'no-store',
  });
  return handleResponse<ImageEntry[]>(response);
}

export async function deleteImage(filename: string): Promise<void> {
  const response = await fetch(`${API_BASE_URL}/history/${encodeURIComponent(filename)}`, {
    method: 'DELETE',
  });
  await handleResponse<void>(response);
}

export async function deleteAllImages(): Promise<void> {
  const response = await fetch(`${API_BASE_URL}/history`, {
    method: 'DELETE',
  });
  await handleResponse<void>(response);
}
