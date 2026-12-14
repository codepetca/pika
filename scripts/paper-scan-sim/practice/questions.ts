// Fixed practice prompts and marking instructions. No reference transcripts here.
export const practiceQuestions = {
  java: {
    6: {
      maxPoints: 4,
      questionText: 'Write public int roundScore(int[] points) in Java. An array holds exactly three round scores. The middle round counts twice. Return the total score.',
      answerKey: 'Give 1 mark each for including the first score, counting the middle score twice, including the third score, and returning the computed total. Do not deduct twice for a missing term. A bare constant without a calculation earns no return point. Accept equivalent Java, including adding the middle score twice.',
      sampleSolution: 'public int roundScore(int[] points) { return points[0] + 2 * points[1] + points[2]; }',
    },
    7: {
      maxPoints: 5,
      questionText: 'Write public int extraMinutes(int[] minutes) in Java. Each entry is a non-negative number of minutes used on one day. The first 30 minutes of each day are free. Return the total number of minutes charged across all days. Return 0 for an empty array.',
      answerKey: 'Give 1 mark each for visiting every day once safely, ignoring days of 30 minutes or less, subtracting 30 on each longer day, accumulating the excess from zero across days, and returning the total including zero for empty input. Accept equivalent approaches such as Math.max.',
      sampleSolution: 'public int extraMinutes(int[] minutes) { int total = 0; for (int day : minutes) { if (day > 30) { total += day - 30; } } return total; }',
    },
  },
  python: {
    6: {
      maxPoints: 4,
      questionText: 'Write the Python function ticket_price(age). Return the movie ticket price in dollars. Ages under 12 pay $6, ages 12 to 64 pay $10, and ages 65 and up pay $7. Assume age is a non-negative integer.',
      answerKey: 'Award 1 mark for the function and parameter, 1 for returning 6 below age 12, 1 for returning 10 from 12 through 64, and 1 for returning 7 from age 65. Accept any equivalent branching order.',
      sampleSolution: 'def ticket_price(age):\n    if age < 12:\n        return 6\n    if age >= 65:\n        return 7\n    return 10',
    },
    7: {
      maxPoints: 5,
      questionText: 'Write the Python function count_digits(text). Use a loop to return the number of digit characters (0 to 9) in text. Count each digit separately, even when several appear together. Ignore other characters.',
      answerKey: 'Award 1 mark each for starting a count at zero, looping over the characters, identifying digits correctly, incrementing once for each digit only, and returning the count after the loop including zero for empty input. Accept isdigit() or another equivalent digit check. A correct non-loop solution loses only the loop mark.',
      sampleSolution: 'def count_digits(text):\n    count = 0\n    for ch in text:\n        if "0" <= ch <= "9":\n            count += 1\n    return count',
    },
  },
}
