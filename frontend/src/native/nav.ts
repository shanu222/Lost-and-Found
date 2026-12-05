import type { useNavigate } from 'react-router-dom';

/** Top-level destinations (bottom bar); everything else gets a back arrow. */
const ROOTS = [/^\/$/, /^\/browse$/, /^\/my(\/(found|lost|claims|alerts))?$/, /^\/messages$/];
export const isRootPath = (p: string) => ROOTS.some((r) => r.test(p));

/** Back within the app's history, or to Home when there is nothing to go back to. */
export function goBack(navigate: ReturnType<typeof useNavigate>) {
  const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
  if (idx > 0) navigate(-1);
  else navigate('/', { replace: true });
}
