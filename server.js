import express from 'express';
import dotenv from 'dotenv';
import fs from 'fs';
import crypto from 'crypto';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenerativeAI } from '@google/generative-ai';

// Load environment variables exclusively from .env.local first, then fallback to .env
dotenv.config({ path: '.env.local' });
dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 8088;

// Local user storage file (gitignored, never exposed publicly)
const DATA_DIR = path.join(__dirname, 'data');
const USERS_FILE = path.join(DATA_DIR, 'users.json');

function readLocalUsers() {
  try {
    if (!fs.existsSync(USERS_FILE)) return [];
    const raw = fs.readFileSync(USERS_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalUsers(users) {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  fs.writeFileSync(USERS_FILE, JSON.stringify(users, null, 2), 'utf8');
}

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, storedHash) {
  const [salt, key] = String(storedHash || '').split(':');
  if (!salt || !key) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(key, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

// Body parsing middleware for JSON and URL-encoded data with high limits for base64 images
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// Block direct HTTP access to sensitive local files & directories
app.use((req, res, next) => {
  const reqPath = req.path.toLowerCase();
  if (
    reqPath.startsWith('/.env') ||
    reqPath.startsWith('/.git') ||
    reqPath.startsWith('/data') ||
    reqPath === '/users.json'
  ) {
    return res.status(403).json({ success: false, error: 'Access denied' });
  }
  next();
});

// Serve static frontend files from workspace root
app.use(express.static(__dirname));

/**
 * POST /api/auth/signup
 * Creates a new local user account stored in gitignored data/users.json.
 */
app.post('/api/auth/signup', (req, res) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    const name = String(req.body.name || '').trim() || email.split('@')[0] || 'Eco Member';

    if (!email || !email.includes('@')) {
      return res.status(400).json({ success: false, error: 'Please enter a valid email address.' });
    }
    if (password.length < 6) {
      return res.status(400).json({ success: false, error: 'Password must be at least 6 characters long.' });
    }

    const users = readLocalUsers();
    if (users.some(u => u.email.toLowerCase() === email)) {
      return res.status(409).json({ success: false, error: 'An account with this email already exists. Please log in.' });
    }

    const newUser = {
      id: 'usr_' + crypto.randomUUID(),
      name,
      email,
      passwordHash: hashPassword(password),
      createdAt: new Date().toISOString()
    };

    users.push(newUser);
    writeLocalUsers(users);

    return res.status(201).json({
      success: true,
      user: {
        id: newUser.id,
        name: newUser.name,
        email: newUser.email
      }
    });
  } catch (err) {
    console.error('Local signup error:', err);
    return res.status(500).json({ success: false, error: 'Failed to create account.' });
  }
});

/**
 * POST /api/auth/login
 * Authenticates a user against gitignored data/users.json.
 */
app.post('/api/auth/login', (req, res) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');

    if (!email || !password) {
      return res.status(400).json({ success: false, error: 'Email and password are required.' });
    }

    const users = readLocalUsers();
    const found = users.find(u => u.email.toLowerCase() === email);
    if (!found || !verifyPassword(password, found.passwordHash)) {
      return res.status(401).json({ success: false, error: 'Invalid email or password.' });
    }

    return res.json({
      success: true,
      user: {
        id: found.id,
        name: found.name,
        email: found.email
      }
    });
  } catch (err) {
    console.error('Local login error:', err);
    return res.status(500).json({ success: false, error: 'Failed to log in.' });
  }
});

/**
 * POST /api/classify
 * Accepts an image (base64 string or data URL), analyzes it with Gemini Vision,
 * and returns structured waste classification JSON.
 */
app.post('/api/classify', async (req, res) => {
  try {
    const apiKey = (process.env.GEMINI_API_KEY || '').trim();
    const { image, mimeType } = req.body;

    if (!image) {
      return res.status(400).json({
        success: false,
        error: 'No image provided. Please send a base64 image or data URL in the request body.'
      });
    }

    // Check if GEMINI_API_KEY is configured
    if (!apiKey || apiKey.length === 0) {
      return res.status(200).json({
        success: false,
        needsKey: true,
        error: 'GEMINI_API_KEY is not configured. Please add your key to .env.local to enable live real-time Gemini Vision classification.',
        data: null
      });
    }

    // Initialize Google Generative AI client
    const genAI = new GoogleGenerativeAI(apiKey);

    // Cleanly strip data URI scheme
    const base64Data = typeof image === 'string' ? image : '';
    const cleanBase64 = base64Data.replace(/^data:image\/(png|jpeg|jpg|webp);base64,/, "");

    const prompt = `You are an expert waste segregation AI. Classify the given image into strictly one of 5 bins:
• GREEN: Biodegradable & Organic kitchen waste, raw peels, leftovers, plant matter.
• BLUE: Clean, segregated dry recyclables (clean pet bottles, dry paper/cardboard, clean soda cans).
• RED: Toxic/Hazardous items, batteries, wires, discarded electronics, chemical containers.
• YELLOW: Sanitary pads, diapers, medical bandages, cotton swabs, clinical waste.
• BLACK: General mixed waste, dust sweepings, cigarette butts, non-recyclable multi-layer packaging, mixed industrial scrap, rubble, or unsegregated debris piles.

CRITICAL OVERRIDE RULE:
- If the image shows mixed scrap, debris mounds, rusty scrap heaps, or unsegregated garbage piles, NEVER categorize it as BLUE.
- Assign it strictly to BLACK (General/Mixed Waste) or RED (if hazardous/e-waste).

Return valid JSON strictly matching this exact schema:
{
  "waste_detected": "",
  "bin_colour": "GREEN" | "BLUE" | "RED" | "YELLOW" | "BLACK",
  "category_name": "",
  "instructions": "",
  "points_value": 
}

Rules:
- bin_colour MUST be strictly one of: "GREEN", "BLUE", "RED", "YELLOW", "BLACK".
- category_name must be a short descriptive name for the waste category.
- instructions must be 1 concise sentence under 20 words for safe disposal.
- points_value must be an integer (10 for GREEN/BLUE/BLACK, 15 for RED/YELLOW).`;

    // Try fast, reliable Gemini Vision models first with seamless fallback
    const candidateModels = [
      'gemini-3.5-flash-lite',
      'gemini-3.8-flash',
      'gemini-2.5-flash'
    ];
    let resultText = null;
    let lastError = null;

    for (const modelName of candidateModels) {
      try {
        const model = genAI.getGenerativeModel({
          model: modelName,
          generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0.1,
            maxOutputTokens: 250
          }
        });

        const response = await model.generateContent(
          [
            prompt,
            {
              inlineData: {
                mimeType: mimeType || "image/jpeg",
                data: cleanBase64
              }
            }
          ],
          { timeout: 15000 }
        );
        resultText = response?.response?.text();
        if (resultText) break;
      } catch (err) {
        lastError = err;
        console.warn(`Model ${modelName} failed:`, err.message);
        if (err.status === 401 || err.status === 403) {
          throw err;
        }
      }
    }

    if (!resultText) {
      throw lastError || new Error('Gemini Vision model call failed.');
    }
    let parsedResult = null;
    try {
      parsedResult = JSON.parse(resultText);
    } catch {
      try {
        const cleaned = resultText.replace(/```json/gi, '').replace(/```/g, '').trim();
        parsedResult = JSON.parse(cleaned);
      } catch {
        const match = resultText.match(/\{[\s\S]*\}/);
        if (match) {
          try {
            parsedResult = JSON.parse(match[0]);
          } catch {}
        }
      }
    }

    if (!parsedResult) {
      throw new Error('Failed to parse Gemini Vision classification response.');
    }

    const wasteDetected = parsedResult.waste_detected || parsedResult.itemName || 'Identified Waste';
    let rawBin = String(parsedResult.bin_colour || parsedResult.binColor || parsedResult.binType || '').trim().toUpperCase();
    const rawCat = String(parsedResult.category_name || parsedResult.category || '').trim().toUpperCase();
    let binColour = 'BLACK';

    // Strict 5-bin resolution with critical override
    if (rawBin === 'GREEN') binColour = 'GREEN';
    else if (rawBin === 'BLUE') binColour = 'BLUE';
    else if (rawBin === 'RED') binColour = 'RED';
    else if (rawBin === 'YELLOW') binColour = 'YELLOW';
    else if (rawBin === 'BLACK') binColour = 'BLACK';
    else if (rawBin.includes('RED') || rawCat.includes('HAZARD') || rawCat.includes('BIOMEDICAL') || rawCat.includes('TOXIC') || rawCat.includes('BATTER') || rawCat.includes('E-WASTE') || rawCat.includes('ELECTRONIC') || rawCat.includes('CHEMICAL') || rawCat.includes('WIRE')) {
      binColour = 'RED';
    } else if (rawBin.includes('BLACK') || rawCat.includes('GENERAL') || rawCat.includes('MIXED') || rawCat.includes('INERT') || rawCat.includes('NON-RECYCL') || rawCat.includes('TRASH') || rawCat.includes('SWEEPING') || rawCat.includes('SCRAP') || rawCat.includes('DEBRIS') || rawCat.includes('RUBBLE') || rawCat.includes('HEAP') || rawCat.includes('MOUND') || rawCat.includes('CIGARETTE') || rawCat.includes('MULTI-LAYER') || rawCat.includes('UNSEGREGATED')) {
      binColour = 'BLACK';
    } else if (rawBin.includes('YELLOW') || rawCat.includes('SANITARY') || rawCat.includes('MEDICAL') || rawCat.includes('HYGIENE') || rawCat.includes('BANDAGE') || rawCat.includes('DIAPER') || rawCat.includes('SWAB') || rawCat.includes('SYRINGE') || rawCat.includes('CLINICAL')) {
      binColour = 'YELLOW';
    } else if (rawBin.includes('GREEN') || rawCat.includes('BIO') || rawCat.includes('ORGANIC') || rawCat.includes('COMPOST') || rawCat.includes('WET') || rawCat.includes('FOOD') || rawCat.includes('PEEL') || rawCat.includes('LEFTOVER') || rawCat.includes('PLANT') || rawCat.includes('KITCHEN')) {
      binColour = 'GREEN';
    } else if (rawBin.includes('BLUE') || rawCat.includes('DRY') || rawCat.includes('RECYCL') || rawCat.includes('PAPER') || rawCat.includes('PLASTIC') || rawCat.includes('METAL') || rawCat.includes('GLASS') || rawCat.includes('BOTTLE') || rawCat.includes('CAN') || rawCat.includes('CARDBOARD')) {
      binColour = 'BLUE';
    }

    const defaultCategories = {
      GREEN: 'Biodegradable & Organic',
      BLUE: 'Dry & Recyclable',
      RED: 'Hazardous & Biomedical',
      YELLOW: 'Sanitary & Medical',
      BLACK: 'General & Mixed'
    };

    const categoryName = parsedResult.category_name || parsedResult.category || defaultCategories[binColour];
    const instructions = parsedResult.instructions || parsedResult.ecoAdvice || 'Place into designated collection bin.';
    const pointsValue = Number(parsedResult.points_value) || (binColour === 'RED' || binColour === 'YELLOW' ? 15 : 10);

    const binTypeNames = {
      GREEN: 'Green Bin (Biodegradable & Organic Waste)',
      BLUE: 'Blue Bin (Dry & Recyclable Waste)',
      RED: 'Red Bin (Hazardous & Biomedical Waste)',
      YELLOW: 'Yellow Bin (Sanitary & Medical Waste)',
      BLACK: 'Black Bin (General & Mixed Waste)'
    };

    return res.json({
      success: true,
      source: 'gemini-vision-live',
      data: {
        waste_detected: wasteDetected,
        bin_colour: binColour,
        category_name: categoryName,
        instructions: instructions,
        points_value: pointsValue,
        // Compatibility properties
        itemName: wasteDetected,
        category: categoryName,
        classification: categoryName,
        binType: binTypeNames[binColour] || `${binColour} Bin`,
        binColor: binTypeNames[binColour] || `${binColour} Bin`,
        ecoAdvice: instructions,
        tip: instructions
      }
    });

  } catch (err) {
    console.error("Gemini Vision Scan Error:", err);
    return res.status(500).json({
      success: false,
      error: err.message || 'Failed to analyze image with Gemini Vision API.'
    });
  }
});


/**
 * GET /api/daily-fact
 * Legacy compatibility endpoint for daily facts & news.
 */
app.get('/api/daily-fact', async (req, res) => {
  try {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || apiKey.trim().length === 0) {
      return res.status(200).json({
        success: false,
        needsKey: true,
        error: 'GEMINI_API_KEY is not configured in .env.local'
      });
    }

    const genAI = new GoogleGenerativeAI(apiKey.trim());
    const candidateModels = [
      'gemini-3.5-flash-lite',
      'gemini-3.8-flash',
      'gemini-2.5-flash'
    ];

    const systemInstruction = `You are an educational environmental mentor. Generate an inspiring, student-focused, relatable environmental breakthrough and a practical daily green habit tip in simple, conversational English.
Return valid JSON only matching this exact schema:
{
  "tag": "e.g. GLOBAL GREEN UPDATE, RECYCLING BREAKTHROUGH, CLEAN ENERGY MILESTONE",
  "title": "concise, engaging headline (max 8 words)",
  "fact": "a compelling, conversational 2-sentence fact explaining real-world positive progress",
  "habitTip": "one easy, actionable daily green habit students and citizens can adopt immediately",
  "icon": "a single relevant emoji (e.g. 🌊, 🌲, 🐝, 🌍, 💡, 🪴, ♻️, 🍃)"
}`;

    const prompt = 'Generate a fresh, unique daily environmental breakthrough and friendly daily green habit tip for students and citizens.';

    let parsedResult = null;
    let lastError = null;

    for (const modelName of candidateModels) {
      try {
        const model = genAI.getGenerativeModel({
          model: modelName,
          generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0.75
          },
          systemInstruction
        });

        const response = await model.generateContent(prompt);
        const text = response.response.text();

        try {
          parsedResult = JSON.parse(text);
        } catch {
          const cleaned = text.replace(/```json/g, '').replace(/```/g, '').trim();
          parsedResult = JSON.parse(cleaned);
        }

        if (parsedResult) break;
      } catch (err) {
        lastError = err;
      }
    }

    if (!parsedResult) {
      throw lastError || new Error('Failed to generate daily eco-fact with Gemini.');
    }

    return res.json({
      success: true,
      data: parsedResult
    });
  } catch (error) {
    console.error('Gemini Fact Error:', error);
    return res.status(500).json({
      success: false,
      error: error.message || 'Failed to fetch Gemini eco fact'
    });
  }
});

// Fallback to index.html for single-page routing
app.use((req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.listen(PORT, () => {
  console.log(`🌿 EcoScan AI server running with Gemini Vision API endpoint at http://localhost:${PORT}`);
  console.log(`🔑 GEMINI_API_KEY status: ${process.env.GEMINI_API_KEY ? 'Configured' : 'Empty in .env.local'}`);
});
