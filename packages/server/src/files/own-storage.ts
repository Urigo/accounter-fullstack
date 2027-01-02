import type { Environment } from '../shared/types/index.js';
import { AzureStorage } from './azure-storage.js';
import { FolderStorage } from './folder-storage.js';
import type { FileStorage } from './storage.js';

/** One for each setting: it remembers who it is towards Azure, so that not every file asks again. */
const made = new WeakMap<object, FileStorage>();

/** The storage that this server runs itself, or null when Cloudinary gets the files. */
export function ownStorageOf({
  fileStorage,
}: Pick<Environment, 'fileStorage'>): FileStorage | null {
  if (!fileStorage) {
    return null;
  }
  let storage = made.get(fileStorage);
  if (!storage) {
    storage =
      'container' in fileStorage
        ? new AzureStorage(fileStorage.container, fileStorage.identity)
        : new FolderStorage(fileStorage.folder);
    made.set(fileStorage, storage);
  }
  return storage;
}
