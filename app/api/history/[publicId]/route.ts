import { NextResponse } from 'next/server';
import { v2 as cloudinary } from 'cloudinary';

export const runtime = 'nodejs';

const cloudinaryConfigured = Boolean(process.env.CLOUDINARY_URL);

if (cloudinaryConfigured) {
  cloudinary.config();
}

export async function DELETE(
  _request: Request,
  { params }: { params: { publicId: string } },
) {
  if (!cloudinaryConfigured) {
    return NextResponse.json({ error: 'Cloudinary not configured' }, { status: 400 });
  }

  const publicId = decodeURIComponent(params.publicId);

  try {
    const result = await cloudinary.uploader.destroy(publicId, { invalidate: true });
    return NextResponse.json(result);
  } catch (error) {
    console.error('[api/history/:id] delete error', error);
    const message = error instanceof Error ? error.message : 'Cloudinary delete failed';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
