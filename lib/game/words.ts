/** Words for Draw and Guess: things you can picture and draw, not ideas that need explaining. Single words, plus a few well-known two-word names. Lower case; guesses are compared without case or spaces. */
export const WORDS: string[] = [
  // animals
  "cat", "dog", "elephant", "giraffe", "penguin", "octopus", "snail", "turtle", "rabbit", "monkey", "lion", "zebra",
  "kangaroo", "owl", "shark", "whale", "dolphin", "crab", "spider", "butterfly", "bee", "snake", "frog", "duck",
  "chicken", "cow", "pig", "horse", "camel", "peacock", "parrot", "bat", "squirrel", "hedgehog", "jellyfish",
  "dinosaur", "unicorn", "dragon", "mosquito", "ant", "crocodile", "panda", "koala", "fox", "deer", "goat",
  "flamingo", "ostrich", "seahorse", "starfish", "lobster", "scorpion", "porcupine", "chameleon", "walrus", "seal",
  "polar bear", "rhinoceros", "hippopotamus", "gorilla", "sloth", "beaver", "raccoon", "skunk", "swan", "eagle",
  "vulture", "woodpecker", "toucan", "pelican", "caterpillar", "ladybug", "dragonfly", "grasshopper", "centipede",
  "cobra", "swordfish", "stingray", "squid", "buffalo", "wolf", "cheetah", "moose", "mammoth", "pufferfish",
  "rooster", "turkey", "tiger", "bear", "sheep", "donkey", "bull", "leopard", "fish", "goose", "crow", "pigeon",
  "puppy", "kitten", "worm", "lizard", "rat",
  // food
  "pizza", "burger", "ice cream", "cake", "donut", "banana", "apple", "mango", "watermelon", "pineapple", "grapes",
  "carrot", "corn", "popcorn", "sandwich", "noodles", "egg", "cheese", "cookie", "chocolate", "lollipop", "coconut",
  "chilli", "onion", "tea", "coffee", "juice", "bread", "pancake", "taco", "sushi", "french fries", "hot dog",
  "kebab", "cupcake", "birthday cake", "croissant", "pretzel", "waffle", "strawberry", "cherry", "pomegranate",
  "jackfruit", "papaya", "kiwi", "avocado", "broccoli", "cauliflower", "pumpkin", "eggplant", "garlic", "peas",
  "milkshake", "teapot", "honey", "sugarcane", "tomato", "potato", "lemon", "orange", "pear", "peach", "cabbage",
  "cucumber", "peanut", "butter", "toast", "soup", "pie", "muffin", "salad", "sausage", "spaghetti", "omelette",
  "rice", "gingerbread",
  // things
  "umbrella", "laptop", "phone", "keyboard", "mouse", "headphones", "camera", "clock", "lamp", "candle", "chair",
  "table", "bed", "pillow", "sofa", "door", "window", "key", "lock", "scissors", "pencil", "eraser", "book",
  "backpack", "glasses", "hat", "shoe", "sock", "shirt", "tie", "watch", "ring", "crown", "balloon", "kite", "gift",
  "trophy", "medal", "guitar", "drum", "piano", "trumpet", "microphone", "television", "remote", "fan", "bucket",
  "broom", "toothbrush", "comb", "mirror", "bottle", "cup", "spoon", "fork", "knife", "plate", "magnet", "battery",
  "bulb", "rocket", "robot", "dice", "puzzle", "ladder", "hammer", "saw", "anchor", "compass", "chandelier",
  "hourglass", "sandcastle", "typewriter", "telescope", "microscope", "binoculars", "stethoscope", "syringe",
  "thermometer", "bandage", "wheelchair", "crutches", "treasure chest", "wallet", "suitcase", "briefcase", "handbag",
  "necklace", "earrings", "bow tie", "sunglasses", "gloves", "scarf", "raincoat", "boots", "high heels", "helmet",
  "zipper", "button", "needle", "yarn", "washing machine", "refrigerator", "microwave", "toaster", "blender",
  "frying pan", "whisk", "chopsticks", "matchbox", "flashlight", "lantern", "traffic light", "mailbox",
  "shopping cart", "bathtub", "shower", "toilet", "faucet", "plunger", "hair dryer", "razor", "lipstick",
  "paintbrush", "easel", "screwdriver", "wrench", "drill", "axe", "shovel", "rake", "wheelbarrow", "birdhouse",
  "scarecrow", "spider web", "mousetrap", "sword", "shield", "cannon", "catapult", "boomerang", "slingshot",
  "handcuffs", "chain", "gear", "domino", "teddy bear", "violin", "saxophone", "accordion", "harp", "flute",
  "gramophone", "radio", "cassette", "joystick", "smartwatch", "tripod", "projector", "bell", "flag", "rope", "bone",
  "straw", "soap", "towel", "belt", "jeans", "skirt", "dress", "jacket", "sweater", "cap", "slippers", "pocket",
  "bracelet", "mug", "jug", "kettle", "bowl", "tray", "oven", "stove", "sink", "mop", "sponge", "dustbin", "curtain",
  "blanket", "cupboard", "drawer", "wardrobe", "bench", "stool", "vase", "iron", "hanger", "socket", "speaker",
  "tablet", "charger", "pen", "crayon", "glue", "letter", "newspaper", "ticket", "coin", "box", "bag", "basket",
  "barrel", "wheel", "nail", "net", "hook", "cradle", "stroller", "doll", "mask", "puppet", "marbles", "lifebuoy",
  "bomb", "torch", "arrow", "target", "dartboard", "drone", "horseshoe", "stamp",
  // places and nature
  "house", "castle", "tent", "bridge", "lighthouse", "pyramid", "temple", "island", "volcano", "mountain", "river",
  "beach", "desert", "forest", "waterfall", "cave", "rainbow", "cloud", "rain", "snowman", "sun", "moon", "star",
  "planet", "comet", "tree", "flower", "cactus", "leaf", "mushroom", "palm tree", "tornado", "lightning", "windmill",
  "skyscraper", "igloo", "treehouse", "hut", "barn", "stadium", "ferris wheel", "roller coaster", "seesaw", "slide",
  "swing", "playground", "swimming pool", "fountain", "escalator", "maze", "tunnel", "taj mahal", "eiffel tower",
  "hospital", "graveyard", "haunted house", "aquarium", "solar system", "meteor", "sunrise", "iceberg", "cliff",
  "sunflower", "rose", "lotus", "bamboo", "bonsai", "acorn", "beehive", "campfire", "snowflake", "icicle", "church",
  "garden", "pond", "farm", "city", "road", "lake", "hill", "park", "school", "airport", "palace", "prison", "tower",
  "zoo", "fence", "gate", "wall", "roof", "chimney", "stairs", "balcony", "fireplace", "sunset", "wave", "puddle",
  "fire", "smoke", "grass", "bush", "branch", "tulip", "rock", "statue", "carousel",
  // transport
  "car", "bus", "train", "bicycle", "scooter", "auto rickshaw", "truck", "airplane", "helicopter", "boat", "ship",
  "submarine", "tractor", "ambulance", "fire truck", "skateboard", "parachute", "motorcycle", "tricycle", "unicycle",
  "race car", "school bus", "forklift", "bulldozer", "excavator", "tank", "spaceship", "satellite", "ufo",
  "speedboat", "sailboat", "canoe", "raft", "pirate ship", "snowmobile", "sledge", "roller skates", "van", "jeep",
  "taxi", "yacht", "tram", "surfboard",
  // actions
  "sleeping", "dancing", "swimming", "running", "cooking", "reading", "singing", "fishing", "juggling", "crying",
  "laughing", "flying", "selfie", "picnic", "skydiving", "haircut", "hugging", "handshake", "cartwheel", "jumping",
  "clapping", "yawning", "sneezing", "kicking", "climbing", "hiding", "digging", "writing", "eating", "drinking",
  "waving", "shouting", "kissing", "cycling", "driving", "skiing", "shaving", "knitting", "painting",
  // office and work
  "calendar", "printer", "stapler", "whiteboard", "chart", "folder", "paperclip", "wifi", "lunch box", "elevator",
  "desk", "notebook", "marker", "envelope", "clipboard", "calculator", "webcam", "monitor", "highlighter", "ruler",
  "globe", "paper plane", "barcode", "credit card", "piggy bank",
  // sports and games
  "cricket", "football", "tennis", "badminton", "chess", "bowling", "golf", "basketball", "boxing", "skipping rope",
  "yoga", "surfing", "skating", "archery", "volleyball", "table tennis", "baseball bat", "snooker", "darts",
  "wrestling", "fencing", "karate", "javelin", "gymnastics", "snowboarding", "trampoline", "podium", "whistle",
  "scoreboard", "goalkeeper", "playing cards", "pinball",
  // characters and misc
  "ghost", "alien", "pirate", "ninja", "wizard", "mermaid", "superhero", "zombie", "vampire", "astronaut", "clown",
  "king", "queen", "chef", "doctor", "police", "farmer", "treasure", "map", "footprint", "heart", "smile", "eye",
  "nose", "ear", "hand", "tooth", "beard", "werewolf", "frankenstein", "mummy", "skeleton", "witch", "fairy", "genie",
  "cyclops", "medusa", "yeti", "giant", "santa claus", "reindeer", "angel", "devil", "knight", "samurai", "cowboy",
  "viking", "caveman", "pharaoh", "magician", "ballerina", "bride", "groom", "baby", "grandmother", "lifeguard",
  "firefighter", "dentist", "barber", "painter", "photographer", "beekeeper", "cupid", "magic wand", "magic carpet",
  "cauldron", "broomstick", "skull", "brain", "ribcage", "fingerprint", "moustache", "ponytail", "mohawk", "muscles",
  "tongue", "eyelashes", "tattoo", "wings", "tail", "horn", "feather", "seashell", "pearl", "diamond", "fireworks",
  "teacher", "nurse", "waiter", "soldier", "prisoner", "princess", "policeman", "pilot", "dancer", "boxer",
  "snowball", "foot", "leg", "mouth", "finger", "hair",
];

/** `count` different random words. */
export function pickWords(count: number, avoid: Set<string> = new Set()): string[] {
  const pool = WORDS.filter((w) => !avoid.has(w));
  const src = pool.length >= count ? pool : WORDS;
  const out = new Set<string>();
  while (out.size < count) out.add(src[Math.floor(Math.random() * src.length)]);
  return [...out];
}

/** Blanks for the word, with chosen letter positions shown. Spaces stay as gaps. */
export function maskWord(word: string, revealed: number[] = []): string[] {
  return [...word].map((ch, i) => (ch === " " ? " " : revealed.includes(i) ? ch : "_"));
}

export const normalise = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Letters that need changing, adding or removing to turn one word into the other. */
function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0]; row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cur = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
  }
  return row[b.length];
}

/**
 * True when a guess is nearly the word ("you're very close"):
 * - a small typo: 1 letter off for short words, 2 for words of 6 letters or more;
 * - a plural or the word with a bit missing ("cats", "elephan");
 * - one part of a two-word answer ("fire" for "fire truck").
 */
export function isClose(guess: string, word: string): boolean {
  const a = normalise(guess), b = normalise(word);
  if (!a || a === b || a.length < 3) return false;
  if (distance(a, b) <= (b.length >= 6 ? 2 : 1)) return true;
  if (b.length >= 5 && (b.startsWith(a) || a.startsWith(b)) && Math.abs(a.length - b.length) <= 3) return true;
  const parts = word.toLowerCase().split(/\s+/).map(normalise).filter((p) => p.length >= 3);
  return parts.length > 1 && parts.some((p) => p === a || distance(p, a) <= 1);
}
