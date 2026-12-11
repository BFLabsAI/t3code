import { msg } from "gt-react";

/** Home picks one quote and one compliment per visit. Authors are names and stay as written. */
export const HOME_QUOTES: ReadonlyArray<{ readonly text: string; readonly author: string }> = [
  {
    text: msg("The impediment to action advances action. What stands in the way becomes the way."),
    author: "Marcus Aurelius",
  },
  { text: msg("Inspiration exists, but it has to find you working."), author: "Pablo Picasso" },
  { text: msg("Real artists ship."), author: "Steve Jobs" },
  { text: msg("The only way to do great work is to love what you do."), author: "Steve Jobs" },
  { text: msg("The best way to predict the future is to invent it."), author: "Alan Kay" },
  { text: msg("Talk is cheap. Show me the code."), author: "Linus Torvalds" },
  { text: msg("Simplicity is prerequisite for reliability."), author: "Edsger W. Dijkstra" },
  { text: msg("Make it work, make it right, make it fast."), author: "Kent Beck" },
  {
    text: msg(
      "If you are not embarrassed by the first version of your product, you have launched too late.",
    ),
    author: "Reid Hoffman",
  },
  { text: msg("What would you do if you weren't afraid?"), author: "Sheryl Sandberg" },
  {
    text: msg("A ship in harbor is safe, but that is not what ships are built for."),
    author: "John A. Shedd",
  },
  { text: msg("Start where you are. Use what you have. Do what you can."), author: "Arthur Ashe" },
  { text: msg("You miss 100% of the shots you don't take."), author: "Wayne Gretzky" },
  { text: msg("Fortune favors the bold."), author: "Virgil" },
  { text: msg("Courage is grace under pressure."), author: "Ernest Hemingway" },
  { text: msg("Nothing will work unless you do."), author: "Maya Angelou" },
  { text: msg("Dream big. Start small. Act now."), author: "Robin Sharma" },
  { text: msg("Ideas are easy. Implementation is hard."), author: "Guy Kawasaki" },
  {
    text: msg("Genius is one percent inspiration and ninety-nine percent perspiration."),
    author: "Thomas Edison",
  },
  {
    text: msg("We are what we repeatedly do. Excellence, then, is not an act, but a habit."),
    author: "Will Durant",
  },
  {
    text: msg("It always seems impossible until it is done."),
    author: "Nelson Mandela",
  },
  { text: msg("Optimism is a force multiplier."), author: "Colin Powell" },
];

export const HOME_COMPLIMENTS: ReadonlyArray<string> = [
  msg("Your agents worked the night shift. Now comes the fun part: you decide."),
  msg("You don't need more time today. You need one good first move, and you have it."),
  msg("Every card you clear sets an agent free. Go multiply yourself."),
  msg("You built a team that never sleeps. Lead it."),
  msg("The busywork is done. What's left is the part only you are great at."),
  msg("You have shipped through worse. This list doesn't stand a chance."),
  msg("Small decisions, made fast. That is how a queue turns into momentum."),
  msg("Your judgment is the one thing nobody can automate. Spend it well today."),
  msg("Big things get built one confident yes at a time."),
  msg("You set the direction, the agents run the miles. Point them somewhere great."),
  msg("Momentum is a choice. Make the first one in the next ten seconds."),
  msg("Future you will be grateful for what you start right now."),
  msg("Sharp mind, clear queue, full day ahead. Perfect conditions for you."),
  msg("Today's ideas are tomorrow's shipped features. Yours are good ones."),
];
