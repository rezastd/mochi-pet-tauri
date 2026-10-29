/**
 * Randomized, context-aware reactions for Pet / Feed interactions.
 * Each entry has a `status` line (shown in the speech bubble, may contain emoji)
 * and a `speech` line (spoken via TTS, kept emoji-free).
 * Avoids repeating the same line twice in a row.
 */
import type { PetStats } from './mood';

export interface Reaction {
  status: string;
  speech: string;
}

type Line = (pet: string, user: string) => Reaction;

const r = (status: string, speech: string): Reaction => ({ status, speech });

const FEED_GENERAL: Line[] = [
  (p, u) => r(`Yum! ${p} loved the snack! 🍙`, `Yum! Thank you for feeding me, ${u}!`),
  (p, u) => r(`*nom nom nom* 🍙✨`, `Nom nom nom! This is so good, ${u}!`),
  (p, u) => r(`${p} does a happy little wiggle! 🍡`, `Mmm, this is my favorite! How did you know?`),
  (p, u) => r(`${p}'s eyes sparkle! 🍰✨`, `Wow, a treat just for me? You're the best, ${u}!`),
  (p, u) => r(`*munch munch* 🍪`, `Munch munch... okay, I might need one more. Just one!`),
  (p, u) => r(`${p} hums while eating 🎶🍙`, `Food tastes better when you share it with me, ${u}.`),
  (p, u) => r(`Delicious! 😋`, `Delicious! My compliments to the chef!`),
  (p, u) => r(`${p} saves a bite for you 🥢`, `Here, I saved you a bite, ${u}. Just kidding, it's all mine!`),
  (p, u) => r(`Crunchy! 🍘`, `Ooh, crunchy! I love that sound.`),
  (p, u) => r(`${p} pats her tummy 🍜`, `Thank you! Now I have energy to cheer you on!`),
  (p, u) => r(`Sweet treat get! 🍓`, `Strawberry flavored? You really spoil me, ${u}.`),
  (p, u) => r(`${p} gives a thumbs up 👍🍱`, `Ten out of ten. Would eat again.`),
];

const FEED_STARVING: Line[] = [
  (p, u) => r(`${p} was SO hungry! 🍙🍙🍙`, `Finally! I was so hungry, ${u}! Thank you thank you!`),
  (p, u) => r(`*inhales snack* 🍜💨`, `Sorry, I ate that really fast. I was starving!`),
  (p, u) => r(`You saved ${p}! 🥹🍙`, `You saved me! My tummy was rumbling so loud.`),
  (p, u) => r(`${p}'s tummy stops growling 🍱`, `Ahh, much better. I thought you forgot about me!`),
];

const FEED_FULL: Line[] = [
  (p, u) => r(`${p} is stuffed! 😵‍💫🍙`, `I'm so full, ${u}! Maybe later?`),
  (p, u) => r(`${p} nibbles politely 🍡`, `Hehe, I'm already full, but I'll take a tiny bite for you.`),
  (p, u) => r(`*food coma incoming* 😴`, `Any more snacks and I'll fall asleep right here!`),
  (p, u) => r(`${p} puffs out her cheeks 🐹`, `Look, my cheeks are full like a hamster!`),
  (p, u) => r(`${p} saves it for later 🎒`, `I'll save this one for later, okay?`),
];

const PET_GENERAL: Line[] = [
  (p, u) => r(`Purrr! ${p} loves you, ${u}! ❤️`, `I love spending time with you, ${u}!`),
  (p, u) => r(`${p} leans into the headpat 🥰`, `Hehe, that tickles!`),
  (p, u) => r(`${p} blushes ☺️💕`, `W-why are you being so sweet all of a sudden?`),
  (p, u) => r(`*happy humming* 🎶`, `Mmm, more headpats please.`),
  (p, u) => r(`${p} closes her eyes happily 😌`, `This is nice. Let's stay like this a little longer.`),
  (p, u) => r(`${p} giggles! 💗`, `Hey! You're messing up my hair! Hehe, I don't mind.`),
  (p, u) => r(`Affection +1 ✨`, `Thank you, ${u}. You always know how to make me smile.`),
  (p, u) => r(`${p} spins around happily 💫`, `Yay! Headpats are the best!`),
  (p, u) => r(`${p} looks up at you 🥺`, `Do you really like me that much?`),
  (p, u) => r(`${p} does a tiny victory pose ✌️`, `I'm the luckiest companion ever!`),
  (p, u) => r(`*nuzzle* 💞`, `Your hand is so warm, ${u}.`),
  (p, u) => r(`${p} beams at you 🌸`, `Okay, now it's your turn. You're doing great today, ${u}!`),
];

const PET_SPAM: Line[] = [
  (p, u) => r(`${p} puffs her cheeks 😤`, `Okay okay, my hair is going to be a total mess!`),
  (p, u) => r(`${p} is overflowing with love 💗💗💗`, `So many headpats! My heart can't take it!`),
  (p, u) => r(`${p} gets dizzy 😵‍💫`, `Whoa, whoa, I'm getting dizzy, ${u}!`),
  (p, u) => r(`${p} grabs your hand 🤝`, `Gotcha! Now you can't stop. Hehe.`),
];

const PET_LONELY: Line[] = [
  (p, u) => r(`${p} perks up instantly! 🥹`, `You're back! I missed you, ${u}!`),
  (p, u) => r(`${p} wraps you in a hug 🤗`, `I was getting lonely. Thanks for noticing me.`),
  (p, u) => r(`${p}'s face lights up ✨`, `Finally some attention! I was waiting for you.`),
];

const PET_SLEEPY: Line[] = [
  (p, u) => r(`${p} yawns and smiles 🥱💕`, `Mmm, keep doing that and I'll fall asleep...`),
  (p, u) => r(`${p} dozes off a little 😴`, `So cozy... five more minutes, ${u}...`),
];

const POKE_BODY: Line[] = [
  (p, u) => r(`Eep! ${p} hops in surprise! 😲✨`, `Eep! Hey, that tickles, ${u}!`),
  (p, u) => r(`${p} twists away giggling 😆`, `Hehe! No fair poking me when I'm not ready!`),
  (p, u) => r(`*boop!* ${p} spins a little 💫`, `Boop! Did you need something, ${u}?`),
  (p, u) => r(`${p} puffs her cheeks playfully 🤭`, `Hey! Headpats go on top of my head, silly!`),
  (p, u) => r(`${p} laughs and turns toward you 🌸`, `Aha, caught me daydreaming! What's up, ${u}?`),
  (p, u) => r(`${p} does a little startled jump! 💗`, `Whoa! You startled me! Hehe, hi ${u}!`),
];

const lastIndex = new Map<string, number>();

function pick(key: string, pool: Line[], pet: string, user: string): Reaction {
  let i = Math.floor(Math.random() * pool.length);
  if (pool.length > 1 && i === lastIndex.get(key)) {
    i = (i + 1 + Math.floor(Math.random() * (pool.length - 1))) % pool.length;
  }
  lastIndex.set(key, i);
  return pool[i](pet, user);
}

let recentPets: number[] = [];

/** Call with stats captured BEFORE the feed is applied. */
export function feedReaction(stats: PetStats, pet: string, user: string): Reaction {
  if (stats.hunger < 30) return pick('feed-starving', FEED_STARVING, pet, user);
  if (stats.hunger > 92) return pick('feed-full', FEED_FULL, pet, user);
  return pick('feed', FEED_GENERAL, pet, user);
}

/** Call with stats captured BEFORE the pet is applied. */
export function petReaction(
  stats: PetStats,
  pet: string,
  user: string,
  zone: 'head' | 'body' = 'head'
): Reaction {
  const now = Date.now();
  recentPets = [...recentPets.filter((t) => now - t < 8000), now];

  if (recentPets.length >= 4 && Math.random() < 0.7) return pick('pet-spam', PET_SPAM, pet, user);
  if (zone === 'body') return pick('poke-body', POKE_BODY, pet, user);
  if (stats.affection < 35) return pick('pet-lonely', PET_LONELY, pet, user);
  if (stats.energy < 30 && Math.random() < 0.6) return pick('pet-sleepy', PET_SLEEPY, pet, user);
  return pick('pet', PET_GENERAL, pet, user);
}
