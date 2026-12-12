//// GENERATED from service declarations / entry.gleam / server.gleam [sha256:b83eee1d76a6] — do not edit
import { validateWho } from '../../yumemi/yumemi/server/contracts.mjs';
import { named as $named } from '../../yumemi/yumemi/server/codec.mjs';
import { modules as $modules } from './names.mjs';

import * as article_blob_save from '../service/article_blob_save.mjs';
import * as root_article_blob_save from './root/article_blob_save.mjs';
import * as article_create from '../service/article_create.mjs';
import * as root_article_create from './root/article_create.mjs';
import * as article_list from '../service/article_list.mjs';
import * as root_article_list from './root/article_list.mjs';
import * as article_media from '../service/article_media.mjs';
import * as root_article_media from './root/article_media.mjs';
import * as article_publish from '../service/article_publish.mjs';
import * as root_article_publish from './root/article_publish.mjs';
import * as article_read from '../service/article_read.mjs';
import * as root_article_read from './root/article_read.mjs';
import * as article_retract from '../service/article_retract.mjs';
import * as root_article_retract from './root/article_retract.mjs';
import * as article_title from '../service/article_title.mjs';
import * as root_article_title from './root/article_title.mjs';
import * as widget_list from '../service/widget_list.mjs';
import * as root_widget_list from './root/widget_list.mjs';

$named(...$modules);

export const registry = [
  { name: 'article_blob_save', module: article_blob_save, root: root_article_blob_save, method: 'POST', path: '/api/articles/:slug/blob_save', fields: ['slug', 'blob', 'existing'], folded: null, entry: 'public' },
  { name: 'article_create', module: article_create, root: root_article_create, method: 'POST', path: '/api/admin/articles', fields: ['slug', 'title', 'body', 'category', 'tags'], folded: null },
  { name: 'article_list', module: article_list, root: root_article_list, method: 'GET', path: '/api/admin/articles', fields: ['limit', 'cursor'], folded: null },
  { name: 'article_media', module: article_media, root: root_article_media, method: 'GET', path: '/api/articles/:slug/media', fields: ['slug'], folded: null, entry: 'public' },
  { name: 'article_publish', module: article_publish, root: root_article_publish, method: 'POST', path: '/api/admin/articles/:slug/publish', fields: ['slug'], folded: null },
  { name: 'article_read', module: article_read, root: root_article_read, method: 'GET', path: '/api/admin/articles/:slug', fields: ['slug'], folded: null },
  { name: 'article_retract', module: article_retract, root: root_article_retract, method: 'POST', path: '/api/admin/articles/:slug/retract', fields: ['slug'], folded: null, entry: 'admin' },
  { name: 'article_title', module: article_title, root: root_article_title, method: 'GET', path: '/api/articles/:slug/title', fields: ['slug'], folded: null, entry: 'public' },
  { name: 'widget_list', module: widget_list, root: root_widget_list, method: 'GET', path: '/api/admin/widgets', fields: ['widget', 'slug'], folded: null },
  { name: 'article_create_public', module: article_create, root: root_article_create, method: 'POST', path: '/api/articles', fields: ['slug', 'title', 'body', 'category', 'tags'], folded: null, target: 'article_create' },
  { name: 'article_list_public', module: article_list, root: root_article_list, method: 'GET', path: '/api/articles', fields: ['limit', 'cursor'], folded: null, target: 'article_list' },
  { name: 'article_publish_public', module: article_publish, root: root_article_publish, method: 'POST', path: '/api/articles/:slug/publish', fields: ['slug'], folded: null, target: 'article_publish' },
  { name: 'article_read_public', module: article_read, root: root_article_read, method: 'GET', path: '/api/articles/:slug', fields: ['slug'], folded: null, target: 'article_read' },
  { name: 'widget_list_public', module: widget_list, root: root_widget_list, method: 'GET', path: '/api/widgets', fields: ['widget', 'slug'], folded: null, target: 'widget_list' },
];

export const byName = Object.fromEntries(registry.filter((record) => !record.target && record.module).map((record) => [record.name, record]));

// Signal targets (0.14): Service -> [root Entity, id column of the root row]. Only the reads of the face's Live Blocks (0.14.1).
export const live = {
  article_create: ['article', 'id'],
  article_publish: ['article', 'id'],
  article_retract: ['article', 'id'],
};

for (const record of registry) if(record.module) validateWho([...record.module.service.allow]);
