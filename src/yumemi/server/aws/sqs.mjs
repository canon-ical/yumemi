// yumemi yumemi/server/aws ── SQS の `SendMessage`(JSON の protocol、`x-amz-target: AmazonSQS.SendMessage`、0.16)。
import { call, regionOf } from "./call.mjs";

/**
 * queue に 1 通送る。返りは JSON を読んだ値(`MessageId`・`MD5OfMessageBody`)。
 * 送り先は `https://sqs.<region>.amazonaws.com/`(region は queueUrl の host、無ければ creds.region)。
 * `x-amzn-query-mode: true` は botocore が SQS に付ける header で、誤りの型の名を従来の形(`AWS.SimpleQueueService.NonExistentQueue`)に保つ。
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
