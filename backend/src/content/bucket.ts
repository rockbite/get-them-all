import { GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';

/** Reference the Storage Bucket variables on the backend and its publishing job. */
export function contentBucket(env: NodeJS.ProcessEnv) {
  const name = env.LTE_BUCKET;
  if (!name) {
    if (env.LTE_ENV === 'production') throw Error('Production event delivery requires LTE_BUCKET');
    return;
  }
  const { LTE_BUCKET_ENDPOINT: endpoint, LTE_BUCKET_REGION: region, LTE_BUCKET_KEY: accessKeyId,
    LTE_BUCKET_SECRET: secretAccessKey } = env;
  if (!endpoint || !region || !accessKeyId || !secretAccessKey) throw Error('Incomplete LTE bucket configuration');
  const client = new S3Client({endpoint, region, credentials: {accessKeyId, secretAccessKey},
    forcePathStyle: env.LTE_BUCKET_PATH_STYLE === 'true', requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED'});
  const address = (sha: string) => ({Bucket: name, Key: 'lte/v1/sha256/' + sha});
  return {
    async put(sha: string, bytes: Buffer) {
      try {
        const head = await client.send(new HeadObjectCommand(address(sha)));
        if (head.ContentLength === bytes.length && head.Metadata?.sha256 === sha) return;
      } catch (error) {
        if ((error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode !== 404) throw error;
      }
      await client.send(new PutObjectCommand({...address(sha), Body: bytes, Metadata: {sha256: sha},
        ContentType: 'application/octet-stream'}));
    },
    async get(sha: string, range?: string) {
      const result = await client.send(new GetObjectCommand({...address(sha), Range: range}));
      if (!result.Body) throw Error('Missing LTE object body');
      return result.Body;
    },
    close() { client.destroy(); },
  };
}
