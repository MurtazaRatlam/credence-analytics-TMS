import { Kafka } from 'kafkajs';
import { config } from './index';

let kafka: Kafka | null = null;

export function getKafka(): Kafka {
  if (!kafka) {
    kafka = new Kafka({
      clientId: config.kafka.clientId,
      brokers: config.kafka.brokers,
      retry: { retries: 5 },
    });
  }
  return kafka;
}

export async function publishTransactionEvent(payload: Record<string, unknown>): Promise<void> {
  const producer = getKafka().producer();
  await producer.connect();
  try {
    await producer.send({
      topic: config.kafka.topic,
      messages: [{ value: JSON.stringify(payload) }],
    });
  } finally {
    await producer.disconnect();
  }
}
