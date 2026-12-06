const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

export function createWorkflowEmailHandler({ supabaseUrl, serviceKey, resendKey, fetchImpl = fetch }) {
  return async request => {
    if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
    if (!supabaseUrl || !serviceKey || !resendKey) return json({ error: 'Email service is not configured' }, 503);
    if (Number(request.headers.get('content-length') ?? 0) > 1024) return json({ error: 'Invalid dispatch' }, 400);
    let input;
    try {
      const text = await request.text();
      if (text.length > 1024) return json({ error: 'Invalid dispatch' }, 400);
      input = JSON.parse(text);
    } catch {
      return json({ error: 'Invalid dispatch' }, 400);
    }
    if (!uuid.test(input?.id ?? '') || !uuid.test(input?.token ?? '')) return json({ error: 'Invalid dispatch' }, 400);
    const rpc = async (name, body) => {
      const response = await fetchImpl(`${supabaseUrl}/rest/v1/rpc/${name}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: serviceKey, Authorization: `Bearer ${serviceKey}` },
        body: JSON.stringify(body), signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) throw new Error('Email queue unavailable');
      return response.json();
    };
    let job;
    try {
      job = await rpc('claim_workflow_email', { p_id: input.id, p_token: input.token });
    } catch {
      return json({ error: 'Email queue unavailable' }, 503);
    }
    if (!job) return json({ processed: false });
    let providerId = null;
    let retry = true;
    let deliveryError = 'Provider request interrupted';
    try {
      const response = await fetchImpl('https://api.resend.com/emails', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${resendKey}`, 'Idempotency-Key': `propel-workflow-${input.id}` },
        body: JSON.stringify({ from: 'Propel Works <notifications@propelwms.com>', to: [job.to], subject: job.subject, text: job.message }),
        signal: AbortSignal.timeout(15000),
      });
      const result = await response.json().catch(() => ({}));
      if (response.ok && typeof result.id === 'string' && result.id) {
        providerId = result.id;
        retry = false;
        deliveryError = null;
      } else {
        retry = response.status === 429 || response.status >= 500 || response.ok;
        deliveryError = `Provider returned HTTP ${response.status}`;
      }
    } catch {
      retry = true;
    }
    try {
      const saved = await rpc('finish_workflow_email', {
        p_id: input.id, p_token: input.token, p_attempt: job.attempt,
        p_provider_id: providerId, p_retry: retry, p_error: deliveryError,
      });
      if (!saved) return json({ error: 'Dispatch result requires reconciliation' }, 503);
    } catch {
      return json({ error: 'Dispatch result requires reconciliation' }, 503);
    }
    return json({ processed: true, accepted: Boolean(providerId), retry });
  };
}
