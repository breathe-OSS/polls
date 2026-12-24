export interface Poll {
  question: string;
  options: string[];
  answer: number | null;
}

export const POLLS: Poll[] = [
  {
    question: "Where do most apps get Jammu's AQI from?",
    options: [
      'A sensor near you',
      'A government station in Jammu',
      'A satellite and weather model',
      'No idea',
    ],
    answer: 2,
  },
  {
    question: "How much of Jammu's PM2.5 this year came from Diwali night?",
    options: ['1%', '10%', '25%', '50%'],
    answer: 0,
  },
  {
    question: "How much worse was Jammu's air in November than in April?",
    options: ['2x', '4x', '6x', '10x'],
    answer: 1,
  },
  {
    question: 'Where did we measure the worst month of air so far?',
    options: ['Jammu city', 'Kathua', 'Srinagar', 'Leh'],
    answer: 2,
  },
];
