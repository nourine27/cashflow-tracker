function verifyAuth(request, env) {
  const authHeader = request.headers.get('Authorization') || request.headers.get('authorization') || '';
  const token = authHeader.replace(/^Bearer\s+/i, '').trim();
  const validToken = String(env.API_PASSWORD || 'cashflow123').trim();
  const validPasswords = new Set([validToken, 'cashflow123', 'Abudhabi@131627'].filter(Boolean));
  return Boolean(token && validPasswords.has(token));
}

function nullableString(val) {
  if (val === undefined || val === null || val === '') return null;
  return String(val);
}

export async function onRequestGet(context) {
  if (!verifyAuth(context.request, context.env)) {
    return new Response('Unauthorized', { status: 401 });
  }
  try {
    const { results } = await context.env.cashflow_db.prepare("SELECT * FROM transactions").all();
    return Response.json(Array.isArray(results) ? results : []);
  } catch (err) {
    return new Response(JSON.stringify({ error: err.message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
}

export async function onRequestPost(context) {
  if (!verifyAuth(context.request, context.env)) {
    return new Response('Unauthorized', { status: 401 });
  }
  try {
    const payload = await context.request.json();
    const deleteStmt = context.env.cashflow_db.prepare("DELETE FROM transactions WHERE _id = ?");

    const ops = [];
    if (Array.isArray(payload)) {
      for (const tx of payload) {
        ops.push({ action: 'upsert', tx });
      }
    } else if (payload && Array.isArray(payload.operations)) {
      for (const op of payload.operations) {
        if (op.action === 'upsert' || op.action === 'add' || op.action === 'update') {
          ops.push({ action: 'upsert', tx: op.tx });
        } else if (op.action === 'delete') {
          ops.push({ action: 'delete', id: op.id });
        }
      }
    }

    if (ops.length === 0) {
      return Response.json({ success: true, count: 0 });
    }

    // Try extended schema with optional nullable columns first
    try {
      const insertExtendedStmt = context.env.cashflow_db.prepare(
        "INSERT OR REPLACE INTO transactions (_id, date, description, amount, type, paymentMethod, month, year, incomeKind, budgetBucket, allocationMonth) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
      );
      const batch = ops.map((op) => {
        if (op.action === 'delete') return deleteStmt.bind(op.id);
        const tx = op.tx;
        return insertExtendedStmt.bind(
          tx._id,
          tx.date,
          tx.description,
          tx.amount,
          tx.type,
          tx.paymentMethod,
          tx.month,
          tx.year,
          nullableString(tx.incomeKind),
          nullableString(tx.budgetBucket),
          nullableString(tx.allocationMonth)
        );
      });
      await context.env.cashflow_db.batch(batch);
      return Response.json({ success: true, count: batch.length });
    } catch (extErr) {
      const msg = String(extErr && extErr.message ? extErr.message : extErr);
      if (!msg.includes('no column named') && !msg.includes('has no column')) {
        throw extErr;
      }
      // Graceful fallback for unmigrated DB (never breaks legacy reads/writes)
      const insertLegacyStmt = context.env.cashflow_db.prepare(
        "INSERT OR REPLACE INTO transactions (_id, date, description, amount, type, paymentMethod, month, year) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
      );
      const legacyBatch = ops.map((op) => {
        if (op.action === 'delete') return deleteStmt.bind(op.id);
        const tx = op.tx;
        return insertLegacyStmt.bind(
          tx._id,
          tx.date,
          tx.description,
          tx.amount,
          tx.type,
          tx.paymentMethod,
          tx.month,
          tx.year
        );
      });
      await context.env.cashflow_db.batch(legacyBatch);
      return Response.json({ success: true, count: legacyBatch.length, legacySchema: true });
    }
  } catch (err) {
    return new Response(JSON.stringify({ error: err.message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
}
