export type SendMessageParams = {
  phone: string;
  messagestring: string;
};

export async function sendMessage({ phone, messagestring}: SendMessageParams): Promise<{ success: boolean; status: number; data?: any }> {
  const url = `https://backend.nabitgao.com:50999/api/send-message`;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  let data;
  try {
    const res = await fetch(url, { method: 'POST', headers, body: JSON.stringify({ phone, messagestring }) });
    console.log(res);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { success: false, status: 400, data };
    }
  } catch (error) {
    return { success: false, status: 500, data: error };
  }
  return { success: true, status: 200, data };
}

