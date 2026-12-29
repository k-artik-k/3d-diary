// Multilingual stopwords for English, Telugu script (\u0C00-\u0C7F), and romanized Telugu (Tenglish).
// Adapted from arKive's local-first normalization sets.

export const ENGLISH_STOPWORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'nor', 'so', 'yet', 'for', 'of', 'in', 'on', 'at', 'to',
  'from', 'by', 'with', 'about', 'against', 'between', 'into', 'through', 'during', 'before',
  'after', 'above', 'below', 'up', 'down', 'out', 'off', 'over', 'under', 'again', 'then',
  'once', 'here', 'there', 'when', 'where', 'why', 'how', 'all', 'any', 'both', 'each', 'few',
  'more', 'most', 'other', 'another', 'some', 'such', 'no', 'not', 'only', 'own', 'same',
  'than', 'too', 'very', 'just', 'can', 'could', 'will', 'would', 'shall', 'should', 'may',
  'might', 'must', 'am', 'is', 'are', 'was', 'were', 'be', 'been', 'being', 'have', 'has',
  'had', 'having', 'do', 'does', 'did', 'doing', 'done', 'i', 'me', 'my', 'myself', 'we', 'us',
  'our', 'you', 'your', 'he', 'him', 'his', 'she', 'her', 'it', 'its', 'they', 'them', 'their',
  'what', 'which', 'who', 'whom', 'whose', 'this', 'that', 'these', 'those', 'if', 'else',
  'because', 'as', 'until', 'till', 'while', 'since', 'though', 'although', 'unless', 'whether',
  'however', 'anyway', 'still', 'even', 'also', 'already', 'always', 'never', 'ever', 'often',
  'really', 'actually', 'basically', 'literally', 'pretty', 'quite', 'kind', 'sort', 'lot',
  'much', 'many', 'bit', 'little', 'day', 'days', 'time', 'times', 'thing', 'things', 'tell',
  'told', 'say', 'said', 'remember', 'happen', 'happened', 'went', 'go', 'going', 'got', 'get',
  'made', 'make', 'yes', 'yeah', 'yep', 'ok', 'okay', 'hmm', 'hey', 'hi', 'hello', 'idk', 'btw',
  'please', 'plz', 'pls', 'didnt', 'dont', 'im', 'ive', 'wasnt', 'werent', 'whats',
]);

export const TELUGU_SCRIPT_STOPWORDS = new Set([
  'నేను', 'నాకు', 'నా', 'నన్ను', 'నువ్వు', 'నీవు', 'నీకు', 'నీ', 'నిన్ను',
  'మేము', 'మనం', 'మాకు', 'మా', 'మన', 'మనకు', 'అతను', 'అతడు', 'ఆమె', 'వాళ్లు', 'వారు',
  'ఇది', 'అది', 'ఇవి', 'అవి', 'ఇక్కడ', 'అక్కడ', 'ఎక్కడ', 'ఎప్పుడు', 'ఎందుకు',
  'ఎలా', 'ఏమి', 'ఏం', 'ఏమిటి', 'ఏదో', 'ఎవరు', 'ఇంకా', 'అంతే', 'కూడా', 'కానీ',
  'అయితే', 'లేదా', 'మరి', 'మరియు', 'అని', 'చాలా', 'కొంచెం', 'బాగా', 'ఒక', 'అన్నీ',
  'తర్వాత', 'తరువాత', 'ముందు', 'లోపల', 'బయట', 'దగ్గర', 'మీద', 'కింద', 'కోసం', 'గురించి',
  'తో', 'లో', 'కి', 'కు', 'గా', 'ఉంది', 'ఉన్నాయి', 'ఉన్నాను', 'ఉన్నాం', 'లేదు', 'లేవు',
  'కాదు', 'కదా', 'అవును', 'సరే', 'అయింది', 'చేశాను', 'చేసాను', 'చేశాం', 'చేసాం',
  'రోజు', 'ఏమైంది', 'జరిగింది', 'గుర్తుందా', 'చెప్పు',
]);

export const TENGLISH_STOPWORDS = new Set([
  'nenu', 'nen', 'naa', 'na', 'naaku', 'naak', 'naku', 'nannu', 'nuvvu', 'nuv', 'nee', 'neeku',
  'memu', 'manam', 'maaku', 'manaku', 'vaadu', 'vadu', 'vaalu', 'vallu', 'aame', 'tanu',
  'adi', 'idi', 'avi', 'ivi', 'akkada', 'ikkada', 'ekkada', 'eppudu', 'appudu', 'ippudu',
  'enduku', 'ela', 'emi', 'em', 'enti', 'ento', 'emaina', 'edo', 'evaru', 'inka', 'anthe',
  'kuda', 'kooda', 'kani', 'kaani', 'ayite', 'aithe', 'ayithe', 'ledu', 'levu', 'le', 'mari',
  'chala', 'chaala', 'konchem', 'baga', 'baaga', 'undi', 'unna', 'unnam', 'unnai', 'unnanu',
  'ayyindi', 'aindi', 'aipoindi', 'aipoyindi', 'kaadu', 'kadu', 'ani', 'ante', 'anta', 'oka',
  'anni', 'motham', 'asalu', 'sare', 'hmm', 'ya', 'ye', 'roju', 'cheppu', 'cheppava',
  'chesanu', 'chesa', 'chesam', 'jarigindi', 'emaindhi', 'emaindi', 'gurthunda', 'gurtunda',
  'gurinchi', 'kosam', 'valla', 'nunchi', 'nundi', 'ki', 'ku', 'lo', 'tho', 'ga',
]);

const DATE_STOPWORDS = new Set([
  'january', 'jan', 'february', 'feb', 'march', 'mar', 'april', 'apr', 'may', 'june', 'jun',
  'july', 'jul', 'august', 'aug', 'september', 'sep', 'sept', 'october', 'oct', 'november',
  'nov', 'december', 'dec', 'today', 'yesterday', 'tomorrow', 'last', 'next', 'this',
  'జనవరి', 'ఫిబ్రవరి', 'మార్చి', 'ఏప్రిల్', 'మే', 'జూన్', 'జులై', 'ఆగస్టు',
  'సెప్టెంబర్', 'అక్టోబర్', 'నవంబర్', 'డిసెంబర్', 'నిన్న', 'ఈరోజు', 'రేపు',
]);

export function isStopword(norm) {
  if (!norm) return true;
  if (ENGLISH_STOPWORDS.has(norm)) return true;
  if (TELUGU_SCRIPT_STOPWORDS.has(norm)) return true;
  if (TENGLISH_STOPWORDS.has(norm)) return true;
  if (DATE_STOPWORDS.has(norm)) return true;
  return false;
}
