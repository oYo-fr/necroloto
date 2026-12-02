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
