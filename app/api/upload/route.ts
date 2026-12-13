import { fal } from "@/lib/fal";

const MAX_BYTES = 10 * 1024 * 1024;

export async function POST(req: Request) {
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) return Response.json({ error: "No file." }, { status: 400 });
  if (!file.type.startsWith("image/")) {
    return Response.json({ error: "Only images are supported." }, { status: 400 });
  }
  if (file.size > MAX_BYTES) return Response.json({ error: "Image must be under 10 MB." }, { status: 400 });
  try {
    const url = await fal.storage.upload(file);
    return Response.json({ url });
  } catch (err) {
    console.error(err);
    return Response.json({ error: "Upload failed. Try again." }, { status: 502 });
  }
}
