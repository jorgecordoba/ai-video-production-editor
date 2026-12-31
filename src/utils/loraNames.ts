import { isPublicHttpsUrl } from './publicUrl.ts';

const NAME = /^(?:(?:huggingface\.co|replicate\.com)\/)?[\w-]+\/[\w.-]+(?:\/[\w.-]+)?$/i;
/** The LoRAs written in the field, by commas. The provider downloads them, so what could be a site and does not say so is refused (#262). */
export const loraWeightsOf = (text = ''): string[] => {
  const all = text.split(',').map((entry) => entry.trim()).filter(Boolean);
  const odd = all.find((entry) => /[\s\p{Cc}]/u.test(entry) || (!isPublicHttpsUrl(entry) && !NAME.test(entry))); // a browser reads over a tab in "ht\ttps:";
  if (odd) throw new Error(`This LoRA cannot be used: ${odd.slice(0, 80)}. Give a public https address, or "owner/name".`);
  return all;
};
