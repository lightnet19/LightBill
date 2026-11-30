export function getToken(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem('lnb_token');
}

export function getUser() {
  if (typeof window === 'undefined') return null;
  const s = localStorage.getItem('lnb_user');
  return s ? JSON.parse(s) : null;
}

export async function apiFetch(url: string, options: RequestInit = {}) {
  const token = getToken();
  const res = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...((options.headers as Record<string, string>) || {}),
    },
  });
  if (res.status === 401) {
    localStorage.removeItem('lnb_token');
    localStorage.removeItem('lnb_user');
    window.location.href = '/';
    throw new Error('Unauthorized');
  }
  return res;
}

/** End the staff session: clears the HttpOnly cookie server-side and local storage. */
export async function logout(): Promise<void> {
  const token = getToken();
  try {
    await fetch('/api/auth/logout', {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
  } catch {
    // Ignore network errors; local state is cleared regardless.
  }
  localStorage.removeItem('lnb_token');
  localStorage.removeItem('lnb_user');
}

export function formatRupiah(amount: number): string {
  return new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(amount);
}

export function formatDate(date: string | Date): string {
  return new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(date));
}

export function formatDateTime(date: string | Date): string {
  return new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(date));
}

export function timeAgo(date: string | Date): string {
  const seconds = Math.floor((Date.now() - new Date(date).getTime()) / 1000);
  if (seconds < 60) return 'Baru saja';
  if (seconds < 3600) return `${Math.floor(seconds / 60)} menit lalu`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} jam lalu`;
  if (seconds < 2592000) return `${Math.floor(seconds / 86400)} hari lalu`;
  return formatDate(date);
}

export async function login(username: string, password: string, tenantSlug?: string) {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password, tenantSlug }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Login gagal');
  }
  localStorage.setItem('lnb_token', data.token);
  localStorage.setItem('lnb_user', JSON.stringify(data.user));
  return data;
}
