/** The owner always; an admin when the ISP says so. An AI agent key never. */
export function mayCancelPayment(user: { role: string; actorType?: string | null }, adminAllowed: boolean): boolean {
  if (user.actorType === 'ai-agent') return false;
  return user.role === 'owner' || (user.role === 'admin' && adminAllowed);
}
