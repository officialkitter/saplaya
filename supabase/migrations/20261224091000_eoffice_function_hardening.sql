-- e-Office trigger functions are not part of the public API.
alter function public.audit_trails_immutable() set search_path = public;
revoke execute on function public.audit_trails_chain() from public, anon, authenticated;
revoke execute on function public.audit_trails_immutable() from public, anon, authenticated;
