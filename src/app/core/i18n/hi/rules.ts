/** Dates and units that appear inside any text. Each rule is applied to the text in turn. */
const SHORT: Record<string, string> = { Jan: 'जन.', Feb: 'फ़र.', Mar: 'मार्च', Apr: 'अप्रै.', May: 'मई', Jun: 'जून', Jul: 'जुला.', Aug: 'अग.', Sep: 'सित.', Oct: 'अक्तू.', Nov: 'नव.', Dec: 'दिस.' };
const LONG: Record<string, string> = { January: 'जनवरी', February: 'फ़रवरी', March: 'मार्च', April: 'अप्रैल', May: 'मई', June: 'जून', July: 'जुलाई', August: 'अगस्त', September: 'सितंबर', October: 'अक्तूबर', November: 'नवंबर', December: 'दिसंबर' };

export const HI_RULES: [RegExp, string | ((...m: string[]) => string)][] = [
  // 20 Nov, 20 Nov 2026
  [/(\d{1,2}) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b/g, (_m, d, mon) => d + ' ' + SHORT[mon]],
  // "Nov 2026" in a calendar title, and a bare "14 Nov – 20 Nov"
  [/\b(January|February|March|April|May|June|July|August|September|October|November|December)\b(?= \d{4})/g, (_m, mon) => LONG[mon]],
  // how long ago
  [/(\d+)\s?s ago/g, '$1 सेकंड पहले'],
  [/(\d+)\s?min ago/g, '$1 मिनट पहले'],
  [/(\d+)\s?h ago/g, '$1 घंटे पहले'],
  [/(\d+)\s?d ago/g, '$1 दिन पहले'],
  [/\bjust now\b/g, 'अभी-अभी'],
  // lengths of time and distances
  [/(\d)\s?km\/h\b/g, '$1 किमी/घंटा'],
  [/(\d)\s?km\b/g, '$1 किमी'],
  [/(\d)\s?kg\b/g, '$1 किग्रा'],
  [/(\d)\s?min\b/g, '$1 मिनट'],
  [/(\d)\s?h\b/g, '$1 घंटे'],
  [/(\d)\s?s\b/g, '$1 सेकंड'],
  [/(\d)\s?days?\b/g, '$1 दिन'],
  [/(\d)\s?hours?\b/g, '$1 घंटे'],
  [/(\d)\s?minutes?\b/g, '$1 मिनट'],
  [/(\d)\s?weeks?\b/g, '$1 सप्ताह'],
  [/(\d)\s?months?\b/g, '$1 महीने'],
  [/(\d)\s?tonnes?\b/g, '$1 टन'],
  [/(\d)\s?V\b/g, '$1 वोल्ट'],
];
