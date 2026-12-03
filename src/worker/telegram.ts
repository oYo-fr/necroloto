/** True when the user is currently a member of the chat, according to the Bot API. */
export async function isChatMember(botToken: string, chatId: number, userId: number): Promise<boolean> {
  const res = await fetch(`https://api.telegram.org/bot${botToken}/getChatMember`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, user_id: userId }),
  });
  if (!res.ok) return false;
  const data = (await res.json()) as { ok: boolean; result?: { status: string; is_member?: boolean } };
  const status = data.result?.status;
  return (
    status === "creator" ||
    status === "administrator" ||
    status === "member" ||
    (status === "restricted" && data.result?.is_member === true)
  );
}

/** Smallest profile photo size kept: avatars are shown up to about 60 px, at 2 or 3x. */
const PHOTO_MIN_SIZE = 160;

/**
 * The user's current profile photo (a JPEG), or null if they have none the bot can see
 * (privacy settings may hide it). The download link holds the bot token: the photo is
 * passed on, never the link.
 */
export async function fetchProfilePhoto(botToken: string, userId: number): Promise<ArrayBuffer | null> {
  const api = (method: string, body: object) =>
    fetch(`https://api.telegram.org/bot${botToken}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }).then((res) => res.json() as Promise<{ ok: boolean; result?: any }>);

  const photos = await api("getUserProfilePhotos", { user_id: userId, limit: 1 });
  const sizes: { file_id: string; width: number }[] | undefined = photos.result?.photos?.[0];
  if (!photos.ok || !sizes?.length) return null;
  const size = sizes.find((s) => s.width >= PHOTO_MIN_SIZE) ?? sizes.at(-1)!;
  const file = await api("getFile", { file_id: size.file_id });
  if (!file.ok || !file.result?.file_path) return null;
  const res = await fetch(`https://api.telegram.org/file/bot${botToken}/${file.result.file_path}`);
  return res.ok ? res.arrayBuffer() : null;
}
