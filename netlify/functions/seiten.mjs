import { getStore } from '@netlify/blobs';
import { seiten } from '../lib/seiten.mjs';

export default req => seiten({
  daten: getStore({ name: 'daten', consistency: 'strong' }),
  dateien: getStore({ name: 'dateien', consistency: 'strong' }),
  env: n => Netlify.env.get(n),
})(req);

export const config = { path: ['/:klasse/:fach/:stunde', '/:klasse/:fach/:stunde/*'], excludedPath: ['/api/*', '/.netlify/*'], preferStatic: true };
