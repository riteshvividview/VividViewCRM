/** Words for Draw and Guess: things you can picture and draw, not ideas that need explaining. Lower case; guesses are compared without case or spaces. */
export const WORDS: string[] = [
  // animals
  "cat", "dog", "elephant", "giraffe", "penguin", "octopus", "snail", "turtle", "rabbit", "monkey", "lion", "zebra",
  "kangaroo", "owl", "shark", "whale", "dolphin", "crab", "spider", "butterfly", "bee", "snake", "frog", "duck",
  "chicken", "cow", "pig", "horse", "camel", "peacock", "parrot", "bat", "squirrel", "hedgehog", "jellyfish",
  "dinosaur", "unicorn", "dragon", "mosquito", "ant", "crocodile", "panda", "koala", "fox", "deer", "goat",
  "flamingo", "ostrich", "seahorse", "starfish", "lobster", "scorpion", "porcupine", "chameleon", "walrus", "seal",
  "polar bear", "rhinoceros", "hippopotamus", "gorilla", "sloth", "beaver", "raccoon", "skunk", "swan", "eagle",
  "vulture", "woodpecker", "toucan", "pelican", "caterpillar", "ladybug", "dragonfly", "grasshopper", "centipede",
  "cobra", "tortoise", "swordfish", "stingray", "squid", "buffalo", "wolf", "cheetah", "moose", "armadillo",
  "anteater", "mammoth", "pufferfish", "rooster", "turkey",
  // food
  "pizza", "burger", "samosa", "dosa", "biryani", "ice cream", "cake", "donut", "banana", "apple", "mango",
  "watermelon", "pineapple", "grapes", "carrot", "corn", "popcorn", "sandwich", "noodles", "egg", "cheese", "cookie",
  "chocolate", "lollipop", "coconut", "chilli", "onion", "tea", "coffee", "juice", "bread", "pancake", "taco",
  "sushi", "jalebi", "french fries", "hot dog", "spring roll", "pani puri", "vada pav", "gulab jamun", "laddu",
  "idli", "chapati", "tandoori chicken", "kebab", "fried egg", "cupcake", "birthday cake", "croissant", "pretzel",
  "waffle", "strawberry", "cherry", "pomegranate", "jackfruit", "papaya", "kiwi", "avocado", "broccoli",
  "cauliflower", "pumpkin", "eggplant", "garlic", "ginger", "peas", "milkshake", "teapot", "ketchup", "honey",
  "sugarcane", "cotton candy", "candy cane", "gingerbread man",
  // things
  "umbrella", "laptop", "phone", "keyboard", "mouse", "headphones", "camera", "clock", "lamp", "candle", "chair",
  "table", "bed", "pillow", "sofa", "door", "window", "key", "lock", "scissors", "pencil", "eraser", "book",
  "backpack", "glasses", "hat", "shoe", "sock", "shirt", "tie", "watch", "ring", "crown", "balloon", "kite", "gift",
  "trophy", "medal", "guitar", "drum", "piano", "trumpet", "microphone", "television", "remote", "fan", "bucket",
  "broom", "toothbrush", "comb", "mirror", "bottle", "cup", "spoon", "fork", "knife", "plate", "magnet", "battery",
  "bulb", "rocket", "robot", "dice", "puzzle", "ladder", "hammer", "saw", "anchor", "compass", "chandelier",
  "hourglass", "sandcastle", "typewriter", "telescope", "microscope", "binoculars", "magnifying glass", "stethoscope",
  "syringe", "thermometer", "bandage", "wheelchair", "crutches", "treasure chest", "wallet", "suitcase", "briefcase",
  "handbag", "necklace", "earrings", "bow tie", "sunglasses", "gloves", "scarf", "raincoat", "boots", "high heels",
  "flip flops", "helmet", "zipper", "button", "needle", "yarn", "sewing machine", "washing machine", "refrigerator",
  "microwave", "toaster", "blender", "frying pan", "pressure cooker", "rolling pin", "whisk", "corkscrew",
  "chopsticks", "matchbox", "fire extinguisher", "flashlight", "lantern", "diya", "traffic light", "stop sign",
  "mailbox", "trash can", "shopping cart", "vending machine", "gas pump", "bathtub", "shower", "toilet", "faucet",
  "plunger", "hair dryer", "razor", "perfume", "lipstick", "paintbrush", "paint palette", "easel", "spray paint",
  "screwdriver", "wrench", "drill", "axe", "shovel", "rake", "wheelbarrow", "lawn mower", "watering can", "birdhouse",
  "scarecrow", "bird cage", "fish tank", "dog house", "spider web", "mousetrap", "bow and arrow", "sword", "shield",
  "cannon", "catapult", "boomerang", "slingshot", "handcuffs", "chain", "gear", "pulley", "domino", "rubiks cube",
  "yo yo", "spinning top", "teddy bear", "rocking horse", "jack in the box", "snow globe", "music box", "violin",
  "saxophone", "accordion", "harp", "tabla", "flute", "tambourine", "gramophone", "radio", "cassette", "joystick",
  "smartwatch", "tripod", "film reel", "clapperboard", "projector", "satellite dish", "solar panel",
  // places and nature
  "house", "castle", "tent", "bridge", "lighthouse", "pyramid", "temple", "island", "volcano", "mountain", "river",
  "beach", "desert", "forest", "waterfall", "cave", "rainbow", "cloud", "rain", "snowman", "sun", "moon", "star",
  "planet", "comet", "tree", "flower", "cactus", "leaf", "mushroom", "palm tree", "tornado", "lightning", "windmill",
  "water well", "skyscraper", "igloo", "treehouse", "hut", "barn", "stadium", "ferris wheel", "roller coaster",
  "merry go round", "seesaw", "slide", "swing", "playground", "swimming pool", "fountain", "escalator",
  "spiral staircase", "maze", "railway track", "tunnel", "dam", "taj mahal", "eiffel tower", "charminar",
  "statue of liberty", "great wall", "big ben", "gas station", "hospital", "graveyard", "haunted house",
  "circus tent", "aquarium", "solar system", "galaxy", "black hole", "eclipse", "meteor", "sunrise", "iceberg",
  "cliff", "coral reef", "oasis", "swamp", "whirlpool", "tsunami", "sunflower", "rose", "lotus", "bamboo", "bonsai",
  "venus flytrap", "acorn", "pine cone", "bird nest", "beehive", "campfire", "snowflake", "icicle",
  // transport
  "car", "bus", "train", "bicycle", "scooter", "auto rickshaw", "truck", "airplane", "helicopter", "boat", "ship",
  "submarine", "tractor", "ambulance", "fire truck", "skateboard", "parachute", "hot air balloon", "motorcycle",
  "tricycle", "unicycle", "bullock cart", "horse carriage", "race car", "limousine", "school bus", "double decker",
  "metro train", "steam engine", "cable car", "forklift", "bulldozer", "excavator", "cement mixer", "crane truck",
  "garbage truck", "tow truck", "tank", "spaceship", "satellite", "ufo", "jet ski", "speedboat", "sailboat", "canoe",
  "raft", "pirate ship", "hang glider", "jet pack", "snowmobile", "sledge", "roller skates", "hoverboard",
  // actions
  "sleeping", "dancing", "swimming", "running", "cooking", "reading", "singing", "fishing", "juggling", "crying",
  "laughing", "flying", "selfie", "picnic", "brushing teeth", "taking a shower", "ironing clothes", "climbing a tree",
  "rock climbing", "scuba diving", "bungee jumping", "skydiving", "weight lifting", "push ups", "pillow fight",
  "arm wrestling", "tug of war", "flying a kite", "walking the dog", "milking a cow", "blowing bubbles",
  "painting a wall", "planting a tree", "rowing a boat", "riding a horse", "playing guitar", "haircut", "hugging",
  "high five", "handshake", "hiccups", "snoring", "sleepwalking", "hide and seek", "leapfrog", "cartwheel",
  "hula hoop", "tightrope walk", "meditation",
  // office and work
  "calendar", "printer", "stapler", "whiteboard", "chart", "folder", "paperclip", "sticky note", "wifi", "lunch box",
  "id card", "elevator", "office chair", "desk", "notebook", "marker", "desk lamp", "photocopier", "water cooler",
  "coffee machine", "tape dispenser", "hole punch", "rubber stamp", "envelope", "clipboard", "calculator",
  "usb drive", "webcam", "router", "monitor", "highlighter", "ruler", "globe", "drawing tablet", "filing cabinet",
  "paper plane", "crumpled paper", "qr code", "barcode", "credit card", "piggy bank", "money bag", "light switch",
  "power plug",
  // sports and games
  "cricket", "football", "tennis", "badminton", "chess", "carrom", "bowling", "golf", "basketball", "boxing",
  "skipping rope", "yoga", "surfing", "skating", "archery", "volleyball", "table tennis", "ice hockey",
  "baseball bat", "snooker", "darts", "kabaddi", "wrestling", "fencing", "karate", "sumo wrestler", "javelin",
  "pole vault", "high jump", "hurdle race", "relay race", "gymnastics", "snowboarding", "trampoline", "finish line",
  "podium", "whistle", "scoreboard", "cricket stumps", "goalkeeper", "playing cards", "snakes and ladders",
  "tic tac toe", "jigsaw", "pinball", "claw machine",
  // characters and misc
  "ghost", "alien", "pirate", "ninja", "wizard", "mermaid", "superhero", "zombie", "vampire", "astronaut", "clown",
  "king", "queen", "chef", "doctor", "police", "farmer", "detective", "treasure", "map", "footprint", "heart",
  "smile", "eye", "nose", "ear", "hand", "tooth", "beard", "werewolf", "frankenstein", "mummy", "skeleton", "witch",
  "fairy", "genie", "centaur", "cyclops", "medusa", "phoenix", "minotaur", "yeti", "giant", "troll", "leprechaun",
  "santa claus", "reindeer", "angel", "devil", "knight", "samurai", "cowboy", "viking", "caveman", "pharaoh",
  "magician", "ballerina", "mime", "juggler", "snake charmer", "bride", "groom", "baby", "grandmother", "lifeguard",
  "firefighter", "surgeon", "dentist", "barber", "painter", "photographer", "plumber", "carpenter", "sailor",
  "scuba diver", "beekeeper", "thief", "cupid", "voodoo doll", "crystal ball", "magic wand", "magic carpet",
  "magic lamp", "time machine", "cauldron", "broomstick", "skull", "brain", "lungs", "ribcage", "backbone",
  "fingerprint", "moustache", "ponytail", "mohawk", "muscles", "tongue", "eyelashes", "tattoo", "wings", "tail",
  "horn", "feather", "seashell", "pearl", "diamond", "gold bar", "wishing well", "message bottle", "jack o lantern",
  "fireworks", "rangoli", "ganesha",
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
