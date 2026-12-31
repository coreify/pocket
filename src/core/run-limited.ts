export async function mapLimited<Input, Output>(
  items: Input[],
  limit: number,
  work: (item: Input) => Promise<Output>
): Promise<Output[]> {
  const results = new Array<Output>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await work(items[index]!);
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, worker)
  );
  return results;
}
