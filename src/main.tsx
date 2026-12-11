import {createRoot} from 'react-dom/client';
import './index.css';

const root = createRoot(document.getElementById('root')!);
const loadPortal = import.meta.env.VITE_PORTAL_BACKEND === 'supabase'
  ? import('./pages/SupabasePortal')
  : import('./App');
void loadPortal.then(({ default: Portal }) => root.render(<Portal />));
