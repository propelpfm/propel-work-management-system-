import { createWorkflowEmailHandler } from './handler.mjs';

Deno.serve(createWorkflowEmailHandler({
  supabaseUrl: Deno.env.get('SUPABASE_URL'),
  serviceKey: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),
  resendKey: Deno.env.get('RESEND_API_KEY'),
}));
