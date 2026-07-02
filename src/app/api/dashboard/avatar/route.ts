import { requireDashboardProfile } from "@/lib/api/dashboard-auth";
import {
  uploadAvatarToBlob,
  validateAvatarFile,
} from "@/lib/blob/avatars";

function validationErrorResponse(error: "empty" | "too_large" | "unsupported_type") {
  const message =
    error === "empty"
      ? "Choose an image to upload."
      : error === "too_large"
        ? "Avatar must be 2 MB or smaller."
        : "Only JPEG, PNG, and WebP images are allowed.";

  return Response.json({ error, message }, { status: 400 });
}

export async function POST(request: Request) {
  const auth = await requireDashboardProfile();
  if (!auth.ok) return auth.response;

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return Response.json({ error: "invalid_form" }, { status: 400 });
  }

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return Response.json({ error: "missing_file" }, { status: 400 });
  }

  const validation = validateAvatarFile(file);
  if (!validation.ok) {
    return validationErrorResponse(validation.error);
  }

  try {
    const blob = await uploadAvatarToBlob({
      file,
      userId: auth.userId,
    });

    return Response.json({
      avatar: {
        url: blob.url,
        pathname: blob.pathname,
        contentType: blob.contentType,
      },
    });
  } catch {
    return Response.json({ error: "upload_failed" }, { status: 500 });
  }
}
