import { getStore } from '@netlify/blobs';
import { api } from '../lib/api.mjs';

export default (req, context) => api({
  daten: getStore({ name: 'daten', consistency: 'strong' }),
  dateien: getStore({ name: 'dateien', consistency: 'strong' }),
  env: n => Netlify.env.get(n),
})(req, context.ip);

export const config = { path: '/api/*' };
