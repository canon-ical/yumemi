// yumemi yumemi/server/aws -- SQS `SendMessage` (JSON protocol, `x-amz-target: AmazonSQS.SendMessage`).
import { call, regionOf } from "./call.mjs";

/**
 * Sends one message to an SQS queue. Returns parsed JSON (`MessageId`, `MD5OfMessageBody`).
 * Uses the region from `queueUrl`'s host (falling back to `creds.region`). Sends
 * `x-amzn-query-mode: true` (matching botocore) to preserve legacy error names such as
 * `AWS.SimpleQueueService.NonExistentQueue`.
 */
export async function sendMessage({ queueUrl, body }, creds) {
  const region = regionOf(new URL(queueUrl).host, "sqs") ?? creds.region;
  return call(
    {
      method: "POST",
      url: `https://sqs.${region}.amazonaws.com/`,
      headers: { "content-type": "application/x-amz-json-1.0", "x-amz-target": "AmazonSQS.SendMessage", "x-amzn-query-mode": "true" },
      body: JSON.stringify({ QueueUrl: queueUrl, MessageBody: body }),
    },
    { creds, service: "sqs", region, label: "sqs SendMessage" },
  );
}
