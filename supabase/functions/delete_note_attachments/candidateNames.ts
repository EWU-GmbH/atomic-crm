const MAX_CANDIDATES_PER_CALL = 100;

// Supports both legacy upstream root uploads (`0.8262106278726917.pdf`)
// and EWU user-scoped private uploads (`<user-uuid>/<file-uuid>.pdf`).
const UPLOADED_FILE_NAME =
  /^(0\.[0-9]+|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(\.[^./]*)?$/i;

type NoteAttachment = {
  path?: string | null;
  src?: string | null;
};

export type WebhookPayload = {
  old_record?: { attachments?: NoteAttachment[] | null } | null;
};

export const getCandidateNames = (payload: WebhookPayload): string[] => {
  const attachments = payload?.old_record?.attachments;
  if (!Array.isArray(attachments)) {
    return [];
  }

  const names = Array.from(
    new Set(
      attachments
        .map(getFileName)
        .filter((name): name is string => name != null),
    ),
  );

  if (names.length > MAX_CANDIDATES_PER_CALL) {
    console.warn("Too many note attachments, only checking the first ones", {
      count: names.length,
      checked: MAX_CANDIDATES_PER_CALL,
    });
  }

  return names.slice(0, MAX_CANDIDATES_PER_CALL);
};

const getFileName = (attachment?: NoteAttachment | null) => {
  const name =
    typeof attachment?.path === "string" && attachment.path !== ""
      ? attachment.path
      : getLastPathSegment(attachment?.src);
  return name != null && UPLOADED_FILE_NAME.test(name) ? name : null;
};

const getLastPathSegment = (src?: string | null) => {
  if (typeof src !== "string") {
    return null;
  }
  try {
    const pathname = new URL(src).pathname;
    return safelyDecodePath(pathname.slice(pathname.lastIndexOf("/") + 1));
  } catch {
    return null;
  }
};

const safelyDecodePath = (path: string) => {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
};
