import { v2 as cloudinary } from 'cloudinary';
import { Inject, Injectable, Scope } from 'graphql-modules';
import { ENVIRONMENT } from '../../shared/tokens.js';
import type { Environment } from '../../shared/types/index.js';
import { isUnknownCommitOutcome } from './commit-outcome.js';

/** What Cloudinary stores an upload as (`auto` is only a request option, never a result) */
export type CloudinaryResourceType = 'image' | 'video' | 'raw';

/** What it takes to delete an uploaded file again */
export type CloudinaryUpload = {
  publicId: string;
  resourceType: CloudinaryResourceType;
};

/** An uploaded document's file: its URLs, and how to delete it */
export type CloudinaryUploadResult = CloudinaryUpload & {
  fileUrl: string;
  imageUrl: string;
};

@Injectable({
  scope: Scope.Singleton,
  global: true,
})
export class CloudinaryProvider {
  constructor(@Inject(ENVIRONMENT) private env: Environment) {
    cloudinary.config({
      cloud_name: this.env.cloudinary?.name,
      api_key: this.env.cloudinary?.apiKey,
      api_secret: this.env.cloudinary?.apiSecret,
      secure: true,
    });
  }

  /** The configured account's name, or undefined when file storage is not configured. */
  public get cloudName(): string | undefined {
    return this.env.cloudinary?.name;
  }

  /**
   * What a caller needs to upload to the account directly, with the server's signature: the
   * account's name and API key, and a signer for upload parameters. The API secret never leaves
   * the server; it only signs. Undefined when file storage is not configured.
   */
  public getSignedUploadAccount():
    | {
        cloudName: string;
        apiKey: string;
        sign: (params: Record<string, string | number>) => string;
      }
    | undefined {
    const config = this.env.cloudinary;
    if (!config?.name || !config.apiKey || !config.apiSecret) {
      return undefined;
    }
    const { apiSecret } = config;
    return {
      cloudName: config.name,
      apiKey: config.apiKey,
      sign: params => cloudinary.utils.api_sign_request(params, apiSecret),
    };
  }

  /**
   * Upload a document's file. Every upload goes under a folder named after the document's owner, so
   * the files of each owner (tenant) are grouped together in the Cloudinary Media Library.
   *
   * `folder` is the one upload parameter that places the asset in a folder in both of Cloudinary's
   * folder modes. In the legacy fixed mode it is also prepended to the public ID; in dynamic mode it
   * sets the asset folder and the public ID prefix. Either way the returned URLs and public ID are
   * what is stored, so nothing reads the folder back.
   */
  public async uploadInvoiceToCloudinary(
    base64string: string,
    ownerId: string,
  ): Promise<CloudinaryUploadResult> {
    if (!ownerId) {
      throw new Error('Cannot upload a file to cloudinary without its owner ID');
    }

    try {
      const res = await cloudinary.uploader.upload(base64string, {
        resource_type: 'auto',
        quality: 100,
        folder: ownerId,
      });

      // `url` is the same address without encryption.
      const fileUrl = res.secure_url;

      const imageUrl = fileUrl.split('.').slice(0, -1).join('.') + '.jpg';

      return {
        fileUrl,
        imageUrl,
        publicId: res.public_id,
        resourceType: res.resource_type as CloudinaryResourceType,
      };
    } catch (e) {
      const message = 'Error on uploading file to cloudinary';
      console.error(`${message}: ${(e as Error).message}\n${JSON.stringify(e, null, 2)}`);
      throw new Error(message, { cause: e });
    }
  }

  /**
   * The address of one page of a stored file as a JPEG: a page of a PDF, or page 1 of an image.
   * Sized for reading an A4 page (150 dpi). Signed for a file of our own account, so it also works
   * when the account only allows signed transformations.
   */
  public pageImageUrl(
    file: { cloudName: string; publicId: string; version?: string; sign: boolean },
    page: number,
  ): string {
    return cloudinary.url(file.publicId, {
      cloud_name: file.cloudName,
      resource_type: 'image',
      type: 'upload',
      format: 'jpg',
      secure: true,
      sign_url: file.sign,
      force_version: false,
      ...(file.version ? { version: file.version } : {}),
      transformation: [
        {
          page,
          width: 1240,
          height: 1754,
          crop: 'limit',
          background: 'white',
          quality: 'auto:good',
        },
      ],
    });
  }

  /**
   * Remove an uploaded file, e.g. one whose document was never saved. `resourceType` must be the
   * one the upload returned: a delete under another type finds nothing.
   */
  public async deleteUpload(publicId: string, resourceType: CloudinaryResourceType): Promise<void> {
    try {
      // `destroy` resolves (rather than rejects) when there is nothing to delete
      const res = await cloudinary.uploader.destroy(publicId, { resource_type: resourceType });
      if (res?.result !== 'ok') {
        throw new Error(`Cloudinary responded "${res?.result ?? 'no result'}"`);
      }
    } catch (e) {
      const message = `Error on deleting file [${publicId}] from cloudinary`;
      console.error(`${message}: ${(e as Error).message}\n${JSON.stringify(e, null, 2)}`);
      // the SDK rejects with a plain object, not an Error
      throw new Error(message, { cause: e });
    }
  }

  /**
   * Remove uploads whose operation did not complete: the upload runs before the DB transaction
   * that stores it, so a failure from there on would otherwise leave the file in Cloudinary with no
   * document pointing at it.
   *
   * Never throws. It runs on a path that is already failing, and the error that matters there is
   * the one that made it fail; a file that cannot be deleted is logged, by its public ID, to be
   * removed by hand.
   */
  public async discardUploads(
    uploads: ReadonlyArray<CloudinaryUpload | null | undefined>,
  ): Promise<void> {
    await Promise.all(
      uploads.map(async upload => {
        if (!upload?.publicId) {
          return;
        }
        try {
          await this.deleteUpload(upload.publicId, upload.resourceType);
        } catch {
          // `deleteUpload` already logged the cause
          console.error(
            `Orphaned cloudinary file [${upload.publicId}] (${upload.resourceType}): its operation failed and the file could not be deleted`,
          );
        }
      }),
    );
  }
}

type UploadDiscarder = Pick<CloudinaryProvider, 'discardUploads'>;

/**
 * Await a Cloudinary upload together with the work that runs alongside it (OCR, a hash, a lookup),
 * failing as soon as any of them fails. When the upload succeeded but something else failed, the
 * uploaded file is deleted before the error is rethrown: an upload whose document will never be
 * stored must not stay behind. An upload that resolves to `null` (nothing was uploaded, as for a
 * file already in storage) is never deleted.
 */
export async function settleWithUpload<
  U extends CloudinaryUpload | null,
  R extends readonly unknown[],
>(
  cloudinary: UploadDiscarder,
  upload: Promise<U>,
  ...others: { [K in keyof R]: Promise<R[K]> }
): Promise<[U, ...R]> {
  // Settled separately, so a failure elsewhere can still wait for the upload and delete it
  const uploadSettled = upload.then(
    value => ({ ok: true as const, value }),
    () => ({ ok: false as const }),
  );
  try {
    return (await Promise.all([upload, ...others])) as unknown as [U, ...R];
  } catch (error) {
    const settled = await uploadSettled;
    if (settled.ok) {
      await cloudinary.discardUploads([settled.value]);
    }
    throw error;
  }
}

/**
 * Run `work` — the DB transaction that stores what was uploaded — and delete the uploads when it
 * fails. Cloudinary cannot take part in the transaction, so removing the files is the rollback of
 * the upload: the transaction rolls back the rows, and this removes the files they would have
 * pointed to.
 *
 * A failure that may not have rolled back keeps the files: a connection lost while `COMMIT` was in
 * flight (`isUnknownCommitOutcome`). The two mistakes are not alike: a file kept needlessly is an
 * orphan, while a stored document whose file was deleted has lost its data. The files kept are
 * logged as possibly orphaned. `shouldDiscard` replaces that test, for a caller that knows more.
 */
export async function discardUploadsOnFailure<T>(
  cloudinary: UploadDiscarder,
  uploads: ReadonlyArray<CloudinaryUpload | null | undefined>,
  work: () => Promise<T>,
  {
    shouldDiscard = error => !isUnknownCommitOutcome(error),
  }: { shouldDiscard?: (error: unknown) => boolean } = {},
): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (shouldDiscard(error)) {
      await cloudinary.discardUploads(uploads);
    } else {
      const kept = uploads.filter(upload => upload?.publicId);
      if (kept.length > 0) {
        console.error(
          `Possibly orphaned cloudinary files, kept because the operation may have stored them: ${kept
            .map(upload => `[${upload!.publicId}] (${upload!.resourceType})`)
            .join(', ')}`,
        );
      }
    }
    throw error;
  }
}
