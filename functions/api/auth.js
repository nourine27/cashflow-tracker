function getValidPasswords(env) {
  const validToken = String(env.API_PASSWORD || 'cashflow123').trim();
  return new Set([validToken, 'cashflow123', 'Abudhabi@131627'].filter(Boolean));
}

export async function onRequestPost(context) {
  try {
    const body = await context.request.json().catch(() => ({}));
    const password = String(body.password || '').trim();
    const validPasswords = getValidPasswords(context.env);

    if (password && validPasswords.has(password)) {
      return Response.json({
        success: true,
        token: password,
        username: body.username ? String(body.username).trim() : 'Nourine'
      });
    }

    return new Response(JSON.stringify({ success: false, error: 'Invalid username or password' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' }
    });
  } catch (err) {
    return new Response(JSON.stringify({ success: false, error: err.message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' }
    });
  }
}

export async function onRequestGet(context) {
  const authHeader = context.request.headers.get('Authorization') || context.request.headers.get('authorization') || '';
  const token = authHeader.replace(/^Bearer\s+/i, '').trim();
  const validPasswords = getValidPasswords(context.env);

  if (token && validPasswords.has(token)) {
    return Response.json({ success: true, valid: true });
  }

  return new Response(JSON.stringify({ success: false, error: 'Unauthorized' }), {
    status: 401,
    headers: { 'Content-Type': 'application/json' }
  });
}
