import { pageData, pageString } from './page-data';
import { mountWorkspaceHome } from './workspace-home.js';

export default function mount() {
  const data = pageData();
  mountWorkspaceHome({ ray: pageString(data, 'ray'), token: pageString(data, 'token') });
}

mount();
