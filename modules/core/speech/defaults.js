export const DEFAULTS = {
  engine: 'system',         // 'system' | 'neural'
  neuralAccepted: false,    // Set only by the user: on the settings page or in the setup window.
  acceptedTerms: '',        // The version accepted in the setup window that was acted upon.
  neuralVoices: {},         // {ru: 'F3', ...}: changes to NEURAL_DEFAULTS.
  voices: {},               // {ru: 'voice name', en: ..., sr: ...} for system voices.
  rate: 1,
  volume: 1,
  follow: true,             // Scroll the page after the sentence being read.
};
const NEURAL_DEFAULTS = {ru: 'F3', en: 'F1'};
// Languages without an own choice sound like English.
export const neuralVoice = (options, lang) => {
  const code = String(lang || 'en').split('-')[0];
  return options.neuralVoices?.[code] ?? NEURAL_DEFAULTS[code] ?? options.neuralVoices?.en ?? NEURAL_DEFAULTS.en;
};
export const RATES = [0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3];
export const clampRate = rate => Math.min(4, Math.max(0.5, Number(rate) || 1));
