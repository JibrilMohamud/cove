/**
 * Cove's own literary-atmosphere word list, written for this project (no
 * third-party lexicon or licence). Each category is a cue family, not an
 * emotion probability: a trained model learns how much each family matters.
 *
 * Entries ending in "*" match any word that starts with the stem (at least
 * four letters before the star). Everything else matches the whole word.
 *
 * `scene` is the matching phrase for the audio side: CLAP scores each
 * recording against "Music for <scene>." so a chapter's strongest cue
 * families can be compared with a recording in shared terms.
 */
export type LexiconCategory = {
  id: string;
  scene?: string;
  words: string[];
};

export const LEXICON_VERSION = "cove-lexicon-v1";

// prettier-ignore
export const LEXICON: LexiconCategory[] = [
  {
    id: "calm",
    scene: "a calm, peaceful afternoon",
    words: [
      "calm*", "quiet*", "peace*", "stillness", "serene*", "tranquil*", "gentle",
      "gently", "soft", "softly", "hush*", "rest", "rested", "resting", "restful", "repose",
      "drows*", "slumber*", "sleep*", "dream*", "lull*", "ease", "leisure*", "idle",
      "placid*", "mild", "contented", "contentment", "comfort*", "linger*", "murmur*", "breeze", "doze*",
      "nap", "relax*", "patient*", "slowly", "unhurried", "sooth*", "balm*", "pause*",
    ],
  },
  {
    id: "tension",
    scene: "a tense, suspenseful moment",
    words: [
      "sudden*", "hurr*", "quick*", "urgent*", "breathless*", "tense", "tension", "suspens*",
      "anxious*", "anxiety", "nervous*", "uneas*", "restless*", "waiting", "watch*", "listen*",
      "crept", "creep*", "stealth*", "silent*", "danger*", "peril*", "risk*", "threat*", "alarm*",
      "warn*", "trap*", "escape*", "pursu*", "chase*", "flee", "fled", "fleeing", "hide", "hid",
      "hidden", "hiding", "secret*", "caught", "seize*", "grip*", "clutch*", "trembl*", "shudder*",
      "heartbeat", "pounding", "pounded", "throb*", "instantly", "quickly",
    ],
  },
  {
    id: "fear",
    scene: "a frightening, ominous night",
    words: [
      "fear*", "afraid", "terror*", "terrif*", "horror*", "horrib*", "dread*", "fright*",
      "scream*", "shriek*", "panic*", "aghast", "ghast*", "ghost*", "phantom*", "spectre*",
      "specter*", "haunt*", "shadow*", "uncanny", "eerie", "weird*", "monster*", "demon*",
      "devil*", "fiend*", "cursed", "curse*", "doom*", "sinister", "menac*", "ominous*",
      "grim", "grisly", "gruesome", "macabre", "corpse*", "skeleton*", "skull*", "vampire*",
      "wolf", "wolves", "howl*", "nightmare*", "unholy", "abyss", "pale", "pallid", "chill*",
    ],
  },
  {
    id: "violence",
    scene: "a violent battle",
    words: [
      "fight*", "fought", "battle*", "attack*", "strike", "struck", "strik*", "blow", "blows",
      "kill*", "slay*", "slain", "slew", "murder*", "stab*", "shot", "shoot*", "gun", "guns", "gunfire", "gunshot", "pistol*",
      "rifle*", "sword*", "blade*", "dagger*", "knife", "knives", "spear*", "arrow*", "wound*",
      "blood*", "bleed*", "bled", "slaughter*", "massacre*", "assault*", "smash*", "crush*",
      "tore", "torn", "tear", "rage*", "fury", "furious*", "savage*", "brutal*", "beat",
      "beaten", "kick*", "punch*", "explos*", "cannon*", "fire", "fired", "firing",
    ],
  },
  {
    id: "motion",
    scene: "a fast chase on horseback",
    words: [
      "ran", "run", "runs", "running", "rush*", "dash*", "leap*", "leapt", "sprang",
      "jump*", "gallop*", "race*", "racing", "sprint*", "swift*", "rapid*", "fast", "faster",
      "charg*", "plung*", "hurl*", "flung", "fling", "swung", "swing*", "spun", "whirl*",
      "dart*", "bolt*", "climb*", "scrambl*", "stumbl*", "tumbl*", "rode", "ride", "riding",
      "drove", "drive", "driving", "burst*", "thrust*", "lunge", "lunged", "lunging", "grab*", "snatch*", "toss*",
    ],
  },
  {
    id: "sadness",
    scene: "a sorrowful farewell",
    words: [
      "sad", "sadly", "sadness", "sorrow*", "grief", "griev*", "mourn*", "weep*", "wept", "tear",
      "tears", "tearful*", "sob", "sobb*", "sobs", "lament*", "melanchol*", "gloom*", "lonel*",
      "lonesome", "alone", "forlorn", "desolat*", "despair*", "hopeless*", "misery", "miserab*",
      "wretch*", "heartbr*", "broken", "lost", "loss", "regret*", "remorse*", "pity", "pitiful",
      "pitied", "sigh", "sighs", "sighed", "sighing", "farewell", "parting", "orphan*", "widow*", "abandon*", "forsak*",
      "weary", "wearily", "weariness", "unhapp*", "dejected", "woe", "woes", "woeful", "anguish*", "ache*",
    ],
  },
  {
    id: "joy",
    scene: "a joyful celebration",
    words: [
      "joy", "joys", "joyful", "joyous", "joyously", "happy", "happily", "happiness", "happier", "happiest", "glad*", "delight*", "cheer*", "merr*", "laugh*", "smil*", "bliss*",
      "rejoic*", "celebrat*", "festiv*", "feast*", "jolly", "jovial", "gay", "gaily", "gaiety",
      "elat*", "exult*", "triumph*", "thrill*", "pleasant*", "pleasure*", "enjoy*", "fun",
      "lively", "bright", "sunny", "bloom*", "radiant*", "beaming", "grin*", "giggl*", "hurrah",
      "hooray", "wonderful", "splendid", "glorious*", "lovely", "charming", "sweet*",
    ],
  },
  {
    id: "tenderness",
    scene: "a tender love scene",
    words: [
      "love", "loved", "loves", "loving", "lover*", "beloved", "darling*", "dear", "dearest",
      "tender*", "affection*", "fond*", "caress*", "embrac*", "kiss*", "heart", "hearts",
      "devot*", "adore*", "ador*", "passion*", "longing", "yearn*", "cherish*", "sweetheart*",
      "romance", "romantic*", "courtship", "courted", "courting", "wooed", "wooing", "wooer", "wed", "wedding*", "marry",
      "married", "marriage", "bride*", "betroth*", "engaged", "engagement", "blush*", "gaze*",
      "warmth", "intimat*", "soul", "souls",
    ],
  },
  {
    id: "anger",
    words: [
      "anger*", "angr*", "wrath*", "furious*", "rage*", "raging", "indignan*", "resent*",
      "hate*", "hatred", "hating", "scorn*", "contempt*", "despis*", "cursed", "cursing", "insult*",
      "quarrel*", "argu*", "shout*", "yell*", "snarl*", "growl*", "glare*", "bitter*",
      "spite*", "vengean*", "reveng*", "outrag*", "seeth*", "vexed", "vexation", "vexing", "irrita*", "annoy*",
    ],
  },
  {
    id: "humor",
    scene: "a playful, comic scene",
    words: [
      "joke*", "jest*", "funny", "comic*", "humou*", "humor*", "absurd*", "ridicul*", "silly",
      "foolish*", "fool", "fools", "nonsense", "prank*", "mischie*", "tease*", "teasing",
      "whimsic*", "droll", "wit", "witty", "amus*", "chuckl*", "giggl*", "playful*", "frolic*",
      "romp*", "clown*", "quaint", "odd", "oddly", "queer", "puzzl*", "bother*", "muddl*",
    ],
  },
  {
    id: "grandeur",
    scene: "a majestic royal procession",
    words: [
      "majest*", "grand", "grandeur", "grandly", "glory", "glori*", "noble*", "nobilit*", "king*", "queen*", "royal*",
      "throne*", "crown*", "palace*", "emperor*", "empire*", "prince*", "princess*", "lord*",
      "triumph*", "magnific*", "splendo*", "heroic*", "hero", "heroes", "valor*", "valour*",
      "honou*", "honor*", "mighty", "vast", "immense*", "lofty", "sublime*", "awe", "awed", "awestruck",
      "banner*", "trumpet*", "herald*", "court", "courtier*", "knight*", "conquer*", "victor*",
    ],
  },
  {
    id: "mystery",
    scene: "a mysterious investigation",
    words: [
      "myster*", "strange*", "secret*", "clue*", "riddle*", "enigma*", "puzzl*", "detect*",
      "inspector*", "investigat*", "suspect*", "suspicio*", "evidence", "crime*", "criminal*",
      "thief", "thieves", "theft", "robb*", "stolen", "steal*", "disguise*", "conceal*",
      "unknown", "unseen", "hidden", "veil*", "cipher*", "inquir*",
      "deduc*", "motive*", "alibi*", "witness*", "police*", "constable*", "solve*",
    ],
  },
  {
    id: "supernatural",
    scene: "a haunted, supernatural place",
    words: [
      "magic*", "enchant*", "spell*", "witch*", "wizard*", "sorcer*", "fairy", "fairies", "elf",
      "elves", "goblin*", "dragon*", "giant*", "dwarf*", "spirit*", "ghost*", "phantom*",
      "apparition*", "vision*", "omen*", "prophec*", "prophet*", "oracle*", "charm*", "potion*",
      "wand*", "curse*", "spectral", "otherworld*", "unearthly", "supernatural", "occult*",
      "seance", "haunted", "conjur*", "talisman*", "amulet*", "ritual*",
    ],
  },
  {
    id: "sacred",
    scene: "a solemn church service",
    words: [
      "god", "gods", "lord", "christ*", "jesus", "holy", "sacred", "divine*", "heaven*", "pray*",
      "prayer*", "church*", "chapel*", "cathedral*", "altar*", "priest*", "bishop*", "monk*",
      "nun", "nuns", "convent*", "monaster*", "abbey*", "saint*", "angel*", "faith*", "soul",
      "sin", "sins", "sinner*", "grace", "blessed", "bless*", "worship*", "hymn*", "psalm*",
      "bible*", "scripture*", "gospel*", "temple*", "eternal*", "solemn*", "reveren*", "pious*",
    ],
  },
  {
    id: "death",
    scene: "a funeral",
    words: [
      "death*", "dead", "die", "died", "dies", "dying", "deceased", "funeral*", "burial*",
      "buried", "bury", "grave", "graves", "graveyard*", "tomb*", "coffin*", "corpse*",
      "cemetery", "churchyard*", "mourn*", "widow*", "perish*", "mortal*", "decay*", "rotten",
      "rotting", "ashes", "dust", "shroud*", "hearse*", "elegy", "epitaph*",
    ],
  },
  {
    id: "darkness",
    scene: "a dark, gloomy night",
    words: [
      "dark*", "night*", "midnight", "gloom*", "shadow*", "shade*", "black*", "dusk", "twilight",
      "dim", "dimly", "murk*", "obscur*", "fog", "foggy", "fogs", "mist*", "smok*", "grey", "gray", "cold",
      "bleak*", "dreary", "dismal*", "sombre", "somber", "moonless", "starless", "candle*",
      "lantern*", "torch*", "cellar*", "dungeon*", "vault*", "cavern*", "cave", "caves",
    ],
  },
  {
    id: "light",
    scene: "a bright sunny morning",
    words: [
      "light", "lights", "lit", "bright*", "sun", "suns", "sunny", "sunlight", "sunshine",
      "sunrise", "dawn*", "morning*", "daylight", "shine", "shines", "shining", "shiny", "shone", "gleam*", "glow*",
      "glitter*", "sparkl*", "golden", "gold", "radian*", "lumin*", "brilliant*",
      "blue", "sky", "skies", "white", "silver*", "dazzl*", "beam*", "noon", "summer*",
    ],
  },
  {
    id: "pastoral",
    scene: "a pastoral countryside landscape",
    words: [
      "field*", "meadow*", "garden*", "flower*", "blossom*", "roses", "grass*", "hill*",
      "valley*", "farm*", "cottage*", "village*", "country", "countryside", "orchard*", "tree",
      "trees", "wood", "woods", "forest*", "grove*", "brook*", "stream*", "river*", "lane*",
      "hedge*", "pasture*", "sheep", "shepherd*", "cattle", "cow", "cows", "bird*", "lark*",
      "nightingale*", "spring", "harvest*", "hay", "leaf", "green", "moss*", "fern*",
    ],
  },
  {
    id: "sea",
    scene: "a stormy sea voyage",
    words: [
      "sea", "seas", "ocean*", "wave*", "tide*", "shore*", "beach*", "coast*", "ship*", "boat*",
      "sail*", "sailor*", "deck*", "mast", "masts", "anchor*", "harbo*", "port", "voyage*", "captain*",
      "crew", "crews", "island*", "isle*", "spray", "surf", "foam*", "salt", "gale*", "tempest*",
      "storm*", "billow*", "hull*", "helm*", "rudder*", "keel*", "whale*", "fish*", "fisherm*",
      "aboard", "ashore", "overboard", "navigat*", "pirate*", "cabin*", "lighthouse*",
    ],
  },
  {
    id: "city",
    scene: "a busy city street",
    words: [
      "city", "cities", "town", "towns", "street*", "london", "paris", "crowd*", "shop*",
      "market*", "carriage*", "cab", "cabs", "omnibus*", "traffic", "lamp*", "pavement*",
      "office*", "clerk*", "factory", "factories", "mill", "mills", "railway*", "train*", "station*",
      "hotel*", "inn", "inns", "tavern*", "alley*", "slum*", "bustl*", "noise*", "noisy",
    ],
  },
  {
    id: "domestic",
    scene: "a quiet, candlelit room at home",
    words: [
      "room", "rooms", "parlou*", "parlor*", "drawing", "kitchen*", "hearth*", "fireside",
      "fireplace", "chair*", "table*", "sofa*", "window*", "door", "doors", "bed", "beds",
      "bedroom*", "chamber*", "house", "houses", "home", "homes", "tea", "breakfast*", "dinner*",
      "supper*", "cup", "cups", "sewing", "sewed", "knit*", "mother*", "father*", "sister*", "brother*",
      "aunt*", "uncle*", "cousin*", "servant*", "maid*", "nurse*", "cosy", "cozy", "lamp*",
    ],
  },
  {
    id: "society",
    scene: "an elegant ballroom",
    words: [
      "ball", "balls", "dance*", "dancing", "gentlem*", "lady", "ladies", "sir", "madam", "miss",
      "mrs", "mr", "society", "fashion*", "manner*", "etiquette", "visit*",
      "acquaint*", "introduc*", "neighbou*", "neighbor*", "estate*", "fortune*", "income*",
      "inherit*", "rank", "gossip*", "conversation*", "invitat*", "guest*", "host", "hosts", "hostess*",
      "card", "cards", "assembl*", "season", "elegan*", "propriety", "respectab*", "polite*",
    ],
  },
  {
    id: "intellect",
    words: [
      "reason*", "thought*", "think*", "idea*", "theor*", "philosoph*", "science*", "scientif*",
      "knowledge", "truth*", "principle*", "argument*", "logic*", "analys*", "method*", "study",
      "studies", "studied", "learn*", "author*", "essay*", "history",
      "historian*", "fact", "facts", "therefore", "however", "moreover", "thus", "hence",
      "nature", "society", "system*", "concept*", "question*", "consider*", "observ*", "evidence",
    ],
  },
  {
    id: "war",
    scene: "a military march",
    words: [
      "war", "wars", "army", "armies", "soldier*", "troop*", "regiment*", "battalion*", "general", "generals",
      "colonel*", "officer*", "captain*", "sergeant*", "enemy", "enemies", "siege*", "campaign*",
      "march*", "camp", "camps", "fort", "fortress*", "trench*", "artiller*", "cavalr*",
      "infantr*", "musket*", "bayonet*", "drum*", "bugle*", "flag*", "retreat*", "advance*",
      "victory", "defeat*", "surrender*", "invad*", "invasion*", "rebel*", "revolution*",
    ],
  },
  {
    id: "journey",
    scene: "an adventurous journey into the wilderness",
    words: [
      "journey*", "travel*", "adventur*", "explor*", "expedition*", "wander*", "road*", "path",
      "paths", "pathway*",
      "trail*", "mountain*", "desert*", "jungle*", "wilderness*", "plains", "prairie*",
      "canyon*", "cliff*", "camp", "horse*", "mule*", "wagon*", "caravan*", "guide*",
      "map", "maps", "compass", "distant", "distance", "horizon*", "frontier*",
      "discover*", "treasure*", "native*", "tribe*", "hunt*", "trap", "rifle*", "gold",
    ],
  },
  {
    id: "storm",
    scene: "a raging thunderstorm",
    words: [
      "storm*", "thunder*", "lightning", "tempest*", "gale*", "hurrican*", "rain", "rains",
      "rained", "raining", "torrent*", "flood*", "wind", "winds", "windy", "howl*", "roar*",
      "lash*", "drench*", "downpour", "cloud*", "blizzard*", "hail", "squall*", "whirlwind*",
      "crash*", "rumbl*", "flash*", "wild", "wildly", "fierce*", "violent*",
    ],
  },
  {
    id: "winter",
    scene: "a snowy winter landscape",
    words: [
      "winter*", "snow*", "ice", "icy", "frost*", "freez*", "froze*", "cold", "colder", "chill*",
      "shiver*", "december", "january", "christmas", "sleigh*", "sledge*", "blizzard*", "arctic*",
      "polar", "glacier*", "white", "numbed", "numbness", "barren",
    ],
  },
  {
    id: "music",
    scene: "a musical evening",
    words: [
      "music*", "song*", "sing", "sings", "singing", "singer*", "sang", "sung", "melod*", "tune*",
      "harmon*", "piano*", "violin*", "fiddle*", "harp*", "organ", "organs", "organist*", "flute*", "guitar*", "lute*", "orchestra*",
      "concert*", "opera*", "chord*", "hymn*", "choir*", "ballad*", "chant*", "whistl*",
      "bell", "bells", "chime*", "rhythm*", "dance*", "waltz*", "minstrel*", "serenad*",
    ],
  },
  {
    id: "childhood",
    scene: "children playing",
    words: [
      "child", "children", "childhood", "baby", "babies", "boy", "boys", "girl", "girls",
      "toy", "toys", "doll*", "play", "played", "playing", "game*", "school*",
      "teacher*", "lesson*", "nursery", "kitten*", "puppy", "puppies", "bunny", "rabbit*",
      "mamma", "mama", "papa", "granny", "grandmother*", "grandfather*", "birthday*", "picnic*",
    ],
  },
  {
    id: "illness",
    words: [
      "ill", "illness", "sick*", "fever*", "disease*", "doctor*", "physician*", "medicin*",
      "pain", "pains", "painful*", "pained", "suffer*", "weak*", "faint*", "pale", "cough*", "plague*", "wound*", "invalid*",
      "hospital*", "nurse*", "bedside", "recover*", "health*", "delirium", "delirious", "agony",
    ],
  },
  {
    id: "commerce",
    words: [
      "money", "pound", "pounds", "shilling*", "dollar*", "price*", "pay", "paid", "debt*",
      "rich", "riches", "wealth*", "poor", "poverty", "business*", "trade*", "merchant*",
      "profit*", "bargain*", "buy", "bought", "sell", "sold", "cost", "costs", "costly", "bank*",
      "loan*", "fortune*", "inherit*", "salary", "wage*", "rent", "landlord*",
    ],
  },
  {
    id: "law",
    words: [
      "law", "laws", "lawyer*", "court*", "judge*", "jury", "trial*", "verdict*", "guilt*",
      "innocen*", "prison*", "jail*", "gaol*", "convict*", "sentence*", "justice", "crime*",
      "government*", "governor*", "parliament*", "senate*", "congress*", "politic*", "election*", "vote*",
      "minister*", "president*", "nation*", "citizen*", "liberty", "rights",
    ],
  },
];

type Matcher = { exact: Map<string, number[]>; stems: Map<string, number[]> };
let cached: Matcher | null = null;

/** Category indices for one lower-case word. Stems match by prefix. */
export function lexiconMatcher(): Matcher {
  if (cached) return cached;
  const exact = new Map<string, number[]>();
  const stems = new Map<string, number[]>();
  LEXICON.forEach((category, index) => {
    for (const entry of category.words) {
      const stem = entry.endsWith("*");
      const key = stem ? entry.slice(0, -1) : entry;
      const map = stem ? stems : exact;
      const list = map.get(key) ?? [];
      if (!list.includes(index)) list.push(index);
      map.set(key, list);
    }
  });
  cached = { exact, stems };
  return cached;
}

export function categoriesOf(word: string): number[] {
  const { exact, stems } = lexiconMatcher();
  let found: number[] | undefined = exact.get(word);
  for (let n = Math.min(word.length, 12); n >= 4; n--) {
    const stem = stems.get(word.slice(0, n));
    if (stem) found = found ? [...new Set([...found, ...stem])] : stem;
  }
  return found ?? [];
}
