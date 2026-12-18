export class ApiError extends Error {
  constructor(message, status = 0, fields) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.fields = fields;
  }
}

/**
 * Тонкая обёртка над fetch для API CashFlow Tracker.
 * При 401 в защищённых разделах сообщает приложению, что сессия завершена.
 */
export async function api(path, { method = 'GET', body, signal } = {}) {
  const headers = {};
  let payload;
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }

  let response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers,
      body: payload,
      credentials: 'same-origin',
      signal,
    });
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
    throw new ApiError('Не удалось связаться с сервером. Проверьте подключение и попробуйте ещё раз.', 0);
  }

  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }

  if (!response.ok) {
    if (response.status === 401 && !path.startsWith('/auth/')) {
      window.dispatchEvent(new Event('cashflow:unauthorized'));
    }
    throw new ApiError(data?.message || 'Не удалось выполнить запрос. Попробуйте ещё раз.', response.status, data?.fields);
  }

  return data;
}

export const apiGet = (path, options) => api(path, { ...options, method: 'GET' });
export const apiPost = (path, body, options) => api(path, { ...options, method: 'POST', body: body ?? {} });
export const apiPatch = (path, body, options) => api(path, { ...options, method: 'PATCH', body: body ?? {} });
export const apiDelete = (path, body, options) => api(path, { ...options, method: 'DELETE', body });
