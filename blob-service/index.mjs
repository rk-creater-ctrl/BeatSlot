import { handleUpload } from "@vercel/blob/client";

const ALLOWED_TYPES = [
  "video/mp4",
  "video/quicktime",
  "video/webm",
  "video/x-matroska",
  "video/x-msvideo",
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/bmp",
  "audio/mpeg",
  "audio/mp3",
  "audio/wav",
  "audio/mp4",
  "audio/x-m4a",
  "audio/aac",
  "audio/ogg",
];

export default {
  async fetch(request) {
    if (request.method !== "POST") {
      return Response.json({ error: "Method not allowed" }, { status: 405 });
    }

    try {
      const body = await request.json();
      const jsonResponse = await handleUpload({
        body,
        request,
        onBeforeGenerateToken: async () => ({
          allowedContentTypes: ALLOWED_TYPES,
          addRandomSuffix: true,
          maximumSizeInBytes: 500 * 1024 * 1024,
        }),
        onUploadCompleted: async () => {
          // Registration happens explicitly after upload returns blob.url to the client.
        },
      });
      return Response.json(jsonResponse);
    } catch (err) {
      return Response.json(
        { error: err?.message || "Blob upload token failed" },
        { status: 400 }
      );
    }
  },
};
