import { getKafka } from '../config/kafka';
import { config } from '../config';

async function run() {
  const kafka = getKafka();
  const consumer = kafka.consumer({ groupId: config.kafka.groupId });

  await consumer.connect();
  await consumer.subscribe({ topic: config.kafka.topic, fromBeginning: false });

  console.log(`Kafka consumer listening on topic: ${config.kafka.topic}`);

  await consumer.run({
    eachMessage: async ({ topic, partition, message }) => {
      const value = message.value?.toString();
      if (!value) return;

      try {
        const event = JSON.parse(value);
        // audit log placeholder — in prod this would go to a warehouse or notification svc
        console.log(
          `[${topic}/${partition}] ${event.eventType} | txn=${event.transactionId} account=${event.accountId} balance=${event.updatedBalance}`
        );
      } catch (err) {
        console.error('Failed to parse event:', err);
      }
    },
  });
}

run().catch((err) => {
  console.error('Consumer crashed:', err);
  process.exit(1);
});
