//// GENERATED from service declarations / entry.gleam / server.gleam [sha256:c10fcd05edb3] — do not edit
import { validateWho } from '../../yumemi/yumemi/server/contracts.mjs';
import { named as $named } from '../../yumemi/yumemi/server/codec.mjs';
import { modules as $modules } from './names.mjs';

import * as note_create from '../service/note_create.mjs';
import * as root_note_create from './root/note_create.mjs';
import * as note_media from '../service/note_media.mjs';
import * as root_note_media from './root/note_media.mjs';
import * as note_read from '../service/note_read.mjs';
import * as root_note_read from './root/note_read.mjs';
import * as note_wake from '../service/note_wake.mjs';
import * as root_note_wake from './root/note_wake.mjs';

$named(...$modules);

export const registry = [
  { name: 'note_create', module: note_create, root: root_note_create, method: 'POST', path: '/api/notes', fields: ['title', 'body'], folded: null },
  { name: 'note_media', module: note_media, root: root_note_media, method: 'GET', path: '/api/notes/:id/media', fields: ['id'], folded: null, entry: 'public' },
  { name: 'note_read', module: note_read, root: root_note_read, method: 'GET', path: '/api/notes/:id', fields: ['id'], folded: null },
  { name: 'note_wake', module: note_wake, root: root_note_wake, method: null, path: null, fields: ['id'], folded: null },
];

export const byName = Object.fromEntries(registry.filter((record) => !record.target && record.module).map((record) => [record.name, record]));

// Signal targets (0.14): Service -> [root Entity, id column of the root row]. Only the reads of the face's Live Blocks (0.14.1).
export const live = {
  note_wake: ['note', 'id'],
};

for (const record of registry) if(record.module) validateWho([...record.module.service.allow]);
