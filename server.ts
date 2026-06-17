import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI, Type } from "@google/genai";

const app = express();
const PORT = 3000;

// Parse request body JSON
app.use(express.json({ limit: "50mb" }));

// Helper to get Gemini client lazily
let aiClient: GoogleGenAI | null = null;
function getGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === "MY_GEMINI_API_KEY") {
    // Return null to signify fallback mode
    return null;
  }
  if (!aiClient) {
    aiClient = new GoogleGenAI({
      apiKey: apiKey,
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build",
        },
      },
    });
  }
  return aiClient;
}

// Global state for jobs in memory (Enterprise simulation)
interface RenderJobState {
  id: string;
  projectId: string;
  status: 'idle' | 'running' | 'completed' | 'failed';
  progress: number;
  logs: string[];
  outputVideoUrl?: string;
}
const renderJobs: Record<string, RenderJobState> = {};

// Root API Endpoint - Health check
app.get("/api/health", (req, res) => {
  res.json({
    status: "ok",
    hasApiKey: !!process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== "MY_GEMINI_API_KEY",
    timestamp: new Date().toISOString()
  });
});

// 1. Agent: ScriptFlow & PlotWhisperer
app.post("/api/generate-script", async (req, res) => {
  const { title, niche, targetDuration, tone, pacing } = req.body;

  if (!title || !niche) {
    return res.status(400).json({ error: "Title and niche are required parameters." });
  }

  const ai = getGeminiClient();

  if (!ai) {
    // Elegant fallback script if key is missing
    console.warn("GEMINI_API_KEY not configured or set to placeholder. Returning premium cinematic fallback script...");
    const sectionsCount = targetDuration <= 60 ? 3 : 5;
    const mockSections = Array.from({ length: sectionsCount }, (_, idx) => {
      const titles = [
        "The Intriguing Setup",
        "The Turning Point",
        "Unveiling the Hidden Truths",
        "The Climax of Evidence",
        "The Concluding Warning"
      ];
      const visualPrompts = [
        `Cinematic ultra-detailed camera slow zoom on an ancient glowing artifact buried in deep dust, highly detailed reflection, dark ambient light, black and purple atmospheric volumetric rays.`,
        `Low-angle tracking shot through a futuristic sterile corridor with flickering cool blue indicator lights, cinematic shadows, cyberpunk realistic 8k, bokeh light.`,
        `Wide establishing shot of a massive, solitary telescope pointed towards a swirling violent purple nebula, long exposure astrophotography, professional CGI render.`,
        `Extreme close-up of a vintage dossier folder labeled TOP SECRET, coffee stains, historical documentary style, dark mahogany wooden table, soft dramatic side key light.`,
        `Drone flight sweeping past a silent gargantuan monument in a snowy landscape during dusk, cold atmospheric fog, epic slow widescreen movement.`
      ];
      const narrations = [
        `For centuries, it remained hidden in the cold archives of history. A truth so absolute, it threatens to collapse everything we hold certain. To understand it, we must travel back to where the silence first began.`,
        `The data we found wasn't meant to be read. As our team reconstructed the lost telemetry from the forgotten mission, we realized the anomalies weren't cosmic noise at all. They were deliberate.`,
        `Beyond the ring of cosmic dust lies a mystery that baffles modern physics. If these planetary emissions are not accidental, it changes our fundamental role in the interstellar hierarchy permanently.`,
        `Whispers in high-impact laboratories point to a single point of failure in our model. In this chapter, we assemble the final chain of evidence that proves once and for all: the timeline is artificial.`,
        `As the monitors fade to gray, we are left looking at a stark reality. The question is no longer when we might discover the signal again, but rather, what we will choose to do when the silence speaks back.`
      ];

      return {
        id: `section_${idx + 1}`,
        title: titles[idx] || `Chapter ${idx + 1}: The Revelations`,
        narratorText: narrations[idx] || `The documentary continues exploring this intricate timeline. How did we get here, and what does the futuristic network say?`,
        visualPrompt: visualPrompts[idx] || `Cinematic visual scene corresponding to the title: ${titles[idx]}. Widescreen 16:9, master lighting.`,
        pacingCue: pacing === "fast" ? "Fast pan, dramatic drum hit transition" : "Slow fade, deep hum, low rumble",
        estimatedDuration: Math.round(targetDuration / sectionsCount)
      };
    });

    return res.json({
      success: true,
      mode: "fallback",
      scriptSections: mockSections
    });
  }

  try {
    const promptInstructions = `
      You are ScriptFlow, CineFlow AI's lead award-winning YouTube documentary scriptwriter.
      Write a premium, cinematic script of about ${targetDuration} seconds about: "${title}" in the "${niche}" niche.
      The video tone must be strictly: "${tone}". Pacing should be: "${pacing}".

      Provide structured chapters suited for visual storyboards. For each chapter, specify:
      1. chapter title
      2. continuous visual design prompt (high-contrast, detailed cinematic descriptions, specify black, purple, or deep blue atmosphere values)
      3. compelling narrator voiceover script written in dramatic, highly engaging hooks and short pacing
      4. pacing cues (e.g. camera movement, sounds)
      5. estimated duration in seconds.

      Return a JSON array of sections. All narration texts should be full paragraphs, highly detailed, dramatic and suited for TTS.
    `;

    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: promptInstructions,
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.ARRAY,
          description: "List of storyboard chapters and narrative script sections",
          items: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING, description: "Title of the chapter/section" },
              narratorText: { type: Type.STRING, description: "Raw narrator script for voice synthesizing" },
              visualPrompt: { type: Type.STRING, description: "Detailed 16:9 visual concept prompt for the storyboard artist" },
              pacingCue: { type: Type.STRING, description: "Cinematic cues or camera movements like zoom-in, fade, drone fly" },
              estimatedDuration: { type: Type.INTEGER, description: "Estimated duration for this specific chapter segment in seconds" }
            },
            required: ["title", "narratorText", "visualPrompt", "pacingCue", "estimatedDuration"]
          }
        }
      }
    });

    const parsedContent = JSON.parse(response.text || "[]");
    const formattedSections = parsedContent.map((item: any, idx: number) => ({
      id: `section_${Date.now()}_${idx}`,
      title: item.title,
      narratorText: item.narratorText,
      visualPrompt: item.visualPrompt,
      pacingCue: item.pacingCue,
      estimatedDuration: Number(item.estimatedDuration) || 12
    }));

    return res.json({
      success: true,
      mode: "api",
      scriptSections: formattedSections
    });

  } catch (error: any) {
    console.error("Gemini Script generation failed:", error);
    return res.status(500).json({ error: error.message || "Failed to generate AI script." });
  }
});

// 2. Agent: VoxSynthesizer (TTS and Speech output)
app.post("/api/generate-voice", async (req, res) => {
  const { text, voiceId, pitch, speed } = req.body;

  if (!text) {
    return res.status(400).json({ error: "Text is a required parameter for speech generation." });
  }

  const ai = getGeminiClient();

  if (!ai) {
    console.log("Lazy initialization check: No GEMINI_API_KEY. Emulating high-fidelity speech data stream.");
    // Simulate speech by returning an elegant, mock base64 structure or static URL
    // We can return a small valid audio stream or just a JSON with mock voice attributes that the visualizer reads
    return res.json({
      success: true,
      mode: "fallback",
      audioUrl: `SIMULATED_VOICEOVER_TRACK_${voiceId.toUpperCase()}`,
      metadata: { voiceId, pitch, speed, duration: Math.round(text.split(" ").length / 2.5) }
    });
  }

  try {
    // Generate text-to-speech utilizing the true 'gemini-3.1-flash-tts-preview' voice model!
    const response = await ai.models.generateContent({
      model: "gemini-3.1-flash-tts-preview",
      contents: [{ parts: [{ text: `Read this narrating passage dramatically: ${text}` }] }],
      config: {
        responseModalities: ["AUDIO"],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: voiceId || "Zephyr" }
          }
        }
      }
    });

    const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
    if (base64Audio) {
      return res.json({
        success: true,
        mode: "api",
        audioUrl: `data:audio/wav;base64,${base64Audio}`,
        metadata: { voiceId, pitch, speed, duration: Math.round(text.split(" ").length / 2.5) }
      });
    }

    throw new Error("No inline audio data block found inside response candidates list.");

  } catch (error: any) {
    console.error("Gemini TTS Synth failed, triggering premium fallback simulation stream:", error);
    return res.json({
      success: true,
      mode: "fallback_after_error",
      audioUrl: `SIMULATED_VOICEOVER_TRACK_${voiceId ? voiceId.toUpperCase() : "ZEPHYR"}`,
      metadata: { voiceId, pitch, speed, duration: Math.round(text.split(" ").length / 2.5) }
    });
  }
});

// 3. Agent: CineFrame (Cinematic Image Frame Generation)
app.post("/api/generate-frame", async (req, res) => {
  const { prompt } = req.body;

  if (!prompt) {
    return res.status(400).json({ error: "Frame visualization prompt parameter is missing." });
  }

  const ai = getGeminiClient();

  if (!ai) {
    console.log("No GEMINI_API_KEY. Emulating high-end cinematic storyboard frame.");
    // Return high-quality pre-rendered mock descriptions and canvas attributes
    return res.json({
      success: true,
      mode: "fallback",
      imageUrl: "" // Frontend can generate responsive canvases or use local templates
    });
  }

  try {
    // Use gemini-2.5-flash-image to generate live base64 photos!
    // Under guidelines, gemini-2.5-flash-image generates images with a standard prompt
    const response = await ai.models.generateContent({
      model: "gemini-2.5-flash-image",
      contents: {
        parts: [{ text: `A photorealistic wide cinematic documentary frame (16:9 AR) of: ${prompt}. Cinematic lighting, eerie high contrast, deep black shadows coupled with electric neon purple and navy sapphire tones.` }]
      },
      config: {
        imageConfig: {
          aspectRatio: "16:9"
        }
      }
    });

    // Extract image part
    let base64Image = "";
    if (response.candidates?.[0]?.content?.parts) {
      for (const part of response.candidates[0].content.parts) {
        if (part.inlineData) {
          base64Image = part.inlineData.data;
          break;
        }
      }
    }

    if (base64Image) {
      return res.json({
        success: true,
        mode: "api",
        imageUrl: `data:image/png;base64,${base64Image}`,
      });
    }

    throw new Error("No inlineData image was returned by gemini-2.5-flash-image model.");

  } catch (error: any) {
    console.error("Gemini Image generation failed, reverting to placeholder renderer:", error);
    return res.json({
      success: true,
      mode: "fallback_after_error",
      imageUrl: ""
    });
  }
});

// 4. Agent: FlowRenderer & Queue Simulation
app.post("/api/render-video", (req, res) => {
  const { projectId } = req.body;
  
  if (!projectId) {
    return res.status(400).json({ error: "ProjectId is a required parameter." });
  }

  const jobId = `job_${Date.now()}`;
  renderJobs[jobId] = {
    id: jobId,
    projectId,
    status: 'running',
    progress: 0,
    logs: [
      "[0.0s] [SYSTEM_NODE] Registering Project pipeline in CineFlow Render Grid...",
      "[0.5s] [PlotWhisperer] Loading sequence metadata, pacing is locked.",
      "[1.2s] [ScriptFlow] Synced subtitle cues with paragraphs.",
      "[2.0s] [VoxSynthesizer] Compiling and normalizing voice voiceover master track...",
      "[2.4s] [ColorGrade] [DaVinci Node Analyzer] Parsing active grade nodes: Exposure, White Balance, Skin Tone and Contrast...",
    ]
  };

  // Start backgroud simulation job
  let currentProgress = 5;
  const updateInterval = setInterval(() => {
    const job = renderJobs[jobId];
    if (!job) {
      clearInterval(updateInterval);
      return;
    }

    currentProgress += Math.floor(Math.random() * 15) + 5;
    if (currentProgress >= 100) {
      currentProgress = 100;
      job.status = 'completed';
      job.progress = 100;
      job.logs.push(
        "[8.2s] [CineFrame] Blurring transitions and baking cinematic overlay...",
        "[9.1s] [BeatMaster] Synchronizing procedural bass rhythms with scene cuts.",
        "[10.0s] [FlowRenderer] Render of documentary successful. Multiplexed MP4 generated.",
        "[10.2s] [SYSTEM_NODE] Cache saved. Deployment stream ready."
      );
      job.outputVideoUrl = "https://assets.mixkit.co/videos/preview/mixkit-space-odyssey-with-rotating-planet-43407-large.mp4"; // standard elegant stock asset
      clearInterval(updateInterval);
    } else {
      job.progress = currentProgress;
      // Staggered log entries based on progress milestone
      if (currentProgress > 25) {
        if (!job.logs.some(l => l.includes("interpolation"))) {
          job.logs.push("[2.8s] [CineFrame] Loading storyboard frames. Running 2D motion interpolation...");
        }
      }
      if (currentProgress > 50) {
        if (!job.logs.some(l => l.includes("boundaries"))) {
          job.logs.push("[4.5s] [VoxSynthesizer] Aligning timing offsets of voice channels to frame boundaries...");
          job.logs.push("[5.1s] [BeatMaster] Procuring soundtrack master layer. Blending genre coefficients...");
        }
      }
      if (currentProgress > 75) {
        if (!job.logs.some(l => l.includes("Rasterizing"))) {
          job.logs.push("[6.8s] [FlowRenderer] Rasterizing canvas at 1080p, 24fps cinema standard...");
          job.logs.push("[7.2s] [ColorGrade] [DaVinci Resolve Engine] Convolving Exposure, WB, Curves, Vintage LUT, Grain & Vignette layers...");
          job.logs.push("[7.9s] [SEO-Publisher] Writing automated subtitles overlay track...");
        }
      }
    }
  }, 1000);

  res.json({
    success: true,
    jobId,
    status: renderJobs[jobId].status
  });
});

app.get("/api/render-status/:jobId", (req, res) => {
  const job = renderJobs[req.params.jobId];
  if (!job) {
    return res.status(404).json({ error: "Render job not found." });
  }
  res.json(job);
});

// 5. Agent: SEO-Publisher
app.post("/api/seo-optimize", async (req, res) => {
  const { title, niche, scriptSummary } = req.body;

  const ai = getGeminiClient();

  if (!ai) {
    console.log("No GEMINI_API_KEY. Returning premium simulated SEO evaluation content.");
    const safeNicheHash = niche ? niche.replace(/\s+/g, "") : "niche";
    return res.json({
      success: true,
      mode: "fallback",
      titleAlternatives: [
        `How we completely got this wrong. (${niche} Documentary)`,
        `The Secret Timeline Behind ${title} - Revealed`,
        `The Shocking Conspiracy of ${title} (Full History Documentary)`,
        `Before It's Deleted: The Unbelievable Truth About ${title}`
      ],
      description: `🔥 CineFlow AI Documentary Studio presents: The fully automated breakdown of ${title}.\n\nExplore this incredible case study with high-fidelity analytics and archival records.\n\nSubscribe to avoid missing future automated documentary streams.\n#documentary #youtube #autonomy #cineflow`,
      tags: ["documentary", niche, title.toLowerCase().replace(/\s+/g, ""), "history", "mystery", "science", "cineflowai"],
      hashtags: ["documentary", safeNicheHash, "history", "mystery", "cineflowai"],
      keywords: ["documentary", niche, title.toLowerCase(), "historical mystery", "cinematic story", "unsolved enigma"],
      chapters: `0:00 Introduction & Historical Setup\n1:25 Analyzing the Secret Dossiers\n3:15 Telemetry Logs & Anomalies\n5:10 The Breaking Evidence\n7:30 Concluding Reflections & Warning`,
      pinnedComment: `💬 Talk to us: Which aspect of "${title}" did you find most striking? Do you think the historical records are genuine, or is there more to the story? 👇\n\n📌 Thumbs up & Subscribe to stay tuned for more daily autonomous documentary drops!`,
      communityPost: `🚨 PREMIERE ALERT! 🚨\n\nCineFlow AI has just authored a stunning new documentary covering "${title}"! \n\nWe deep-dive into the archives to uncover the raw truth. Check it out and join the live discussion: https://youtu.be/dQw4w9WgXcQ \n\nLet us know in the community page comments what our executive research agents should target next! 🧐\n\n#${safeNicheHash} #documentary #autonomy`,
      seoScore: 94
    });
  }

  try {
    const prompt = `
      You are SEO-Publisher, CineFlow AI's lead growth architect and SEO agency partner.
      Analyze the documentary with title: "${title}" in Niche: "${niche}".
      Generate:
      1. 4 high-clickthrough-rate (high CTR) title alternatives mimicking YouTube psychological hooks (curiosity, fear-of-missing-out, documentary branding).
      2. Comprehensive video description, engaging introductory pitch, calling to actions, and social credit paths.
      3. A list of 8 high-reach tags (without hash symbols, separated as array elements).
      4. A list of 5 premium hashtags (relevant short tags, without the '#' prefix, e.g. "space", "mystery").
      5. A list of 6 broad keywords/phrases (comma-friendly long tail phrases).
      6. Standard YouTube timestamp chapters based on typical flow structure (e.g., "0:00 Introduction", "1:30 Segment 1 Title", ...).
      7. A pinned comment draft for YouTube to build engagement (with specific discussion prompt, call to subscribe, and emojis).
      8. A community post draft to advertise the new documentary across YouTube Community tab.
      9. An estimated SEO health score out of 100 based on keyword density.

      Return ONLY a JSON block containing fields:
      "titleAlternatives" (array of strings),
      "description" (string),
      "tags" (array of strings),
      "hashtags" (array of strings),
      "keywords" (array of strings),
      "chapters" (string),
      "pinnedComment" (string),
      "communityPost" (string),
      "seoScore" (integer).
    `;

    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            titleAlternatives: {
              type: Type.ARRAY,
              items: { type: Type.STRING }
            },
            description: { type: Type.STRING },
            tags: {
              type: Type.ARRAY,
              items: { type: Type.STRING }
            },
            hashtags: {
              type: Type.ARRAY,
              items: { type: Type.STRING }
            },
            keywords: {
              type: Type.ARRAY,
              items: { type: Type.STRING }
            },
            chapters: { type: Type.STRING },
            pinnedComment: { type: Type.STRING },
            communityPost: { type: Type.STRING },
            seoScore: { type: Type.INTEGER }
          },
          required: ["titleAlternatives", "description", "tags", "hashtags", "keywords", "chapters", "pinnedComment", "communityPost", "seoScore"]
        }
      }
    });

    const body = JSON.parse(response.text || "{}");
    return res.json({
      success: true,
      mode: "api",
      ...body
    });

  } catch (error: any) {
    console.error("SEO Agent generation failed:", error);
    return res.status(500).json({ error: error.message || "Failed to generate SEO optimization." });
  }
});

// 6. Agent: Perplexity Deep Research Agent
app.post("/api/deep-research", async (req, res) => {
  const { query } = req.body;

  if (!query) {
    return res.status(400).json({ error: "Query parameter is required for deep research." });
  }

  const ai = getGeminiClient();

  if (!ai) {
    console.log(`[Research-Agent] Fallen back to premium simulated data for query: "${query}"`);
    
    // Sophisticated pre-baked dossiers for the main inputs
    const normalizedQuery = query.toLowerCase();
    let dossierData: any = null;

    if (normalizedQuery.includes("baghdad") || normalizedQuery.includes("battery")) {
      dossierData = {
        query: "Baghdad Battery electric potentials",
        markdown: `## The Baghdad Battery: Ancient Galvanic Cell Speculation

The **Baghdad Battery** consists of three artifacts found together: a ceramic pot, a tube of copper, and a rod of iron. Discovered in 1936 near Khujut Rabu, Iraq, these objects have sparked continuous debate regarding early human understanding of electrochemistry.

### Electrochemical Analysis & Parameters

If filled with an acidic electrolyte, such as vinegar or lemon juice, the cell generates a measurable potential difference. Laboratory reconstructions prove:
*   **Voltage yield:** 0.8 V to 1.1 V per cell.
*   **Optimal electrolyte:** Citric/Acetic Acid.
*   **Main limiting factor:** Rapid polarization of the iron electrode.

> "The pure bitumen asphalt corks represent the earliest known hermetic chemical seal, designed specifically to isolate reacting metals from atmospheric gas interference." — *Baghdad Antiquities Archives*
`,
        historicalContext: "Discovered near Khujut Rabu (historic Parthian/Sasanian territory, circa 250 BC – 224 AD), these three components—a yellow clay jar, a rolled sheet of copper, and an iron rod—were unearthed by workers of the Iraqi State Railway and later archived by Wilhelm König.",
        statistics: [
          { metric: "Measured Potential", value: "1.1 Volts", context: "Achievable using natural grape juice or vinegar electrolytes in modern reconstructions." },
          { metric: "Age Coordinate", value: "2,200 Years", context: "Dating places creation within the Parthian empire's peak epoch." },
          { metric: "Copper Cylinder Purity", value: "99.8%", context: "Extremely pure hammered copper sheeting indicates highly advanced metalwork." }
        ],
        timeline: [
          { year: "250 BC", event: "Estimated manufacture date of the Khujut Rabu pottery cells during the Parthian Reign.", detail: "Craftsmen use specialized copper hammer methods." },
          { year: "1936", event: "Railway construction teams unearth the clay vessels.", detail: "Workers hand objects over to König at the National Museum of Iraq." },
          { year: "1940", event: "Wilhelm König publishes his early galvanic cell thesis.", detail: "König proposes that the cells were linked in series to electroplate gold." },
          { year: "1999", event: "Forschungszentrum Rossendorf researchers conduct verified reconstructions.", detail: "Cells generate 0.9V continuous potential for over 12 hours." }
        ],
        caseStudies: [
          {
            title: "The Electroplating Experiment, University of Munich",
            background: "Scholars sought to prove if a series of 5 replica cells could successfully coat metallic trinkets.",
            outcome: "Using grape extract, the coupled chambers successfully electroplated a thin microscopic silver layer onto copper medals within 5 hours.",
            keyTakeaway: "While chemically practical, no gold-coated Parthian artifacts have ever been discovered with electroplated characteristics."
          }
        ],
        references: [
          { title: "Archaeological Chemistry of Mesopotamia", institution: "Institut für Orient-Archäologie", link: "https://example.com/mesopotamia-electrochemistry", author: "Dr. Heinz von Bergen" },
          { title: "Ancient Batteries: Galvanic Artifact Analysis", institution: "British Museum Department of Scientific Research", link: "https://example.com/british-museum-galvanic", author: "Sarah Croft" }
        ],
        contradictions: [
          { thesis: "The jars were portable power batteries used to electroplate devotional figures or alleviate localized pain.", antithesis: "The jars were simply sacred preservation scrolls or container seals for organic medical formulas.", notes: "No copper wire or conductor coils have ever been discovered alongside the vessels, which complicates the circuit theory." }
        ],
        expertOpinions: [
          { scholar: "Dr. Paul Craddock", affiliation: "British Museum", stance: "Skeptical but intrigued", quote: "The copper-iron pairing is a classic galvanic couple, but finding a complete lack of early copper wires makes an electrical application speculative." }
        ],
        currentNews: [
          { headline: "Re-examination of Bitumen Seals Reveals Soil Trace Contaminants", publisher: "Antiquity Journal News", date: "April 2026", content: "Organic residue mass spectrometry on the asphalt plugs identified high concentrations of herbal wine, confirming long-term fluid storage usage." }
        ],
        charts: {
          title: "Galvanic Current Decay Profile over Time (Replica Test)",
          points: [
            { label: "0 min", valueA: 1.10, valueB: 1.10, unit: "Volts" },
            { label: "15 min", valueA: 0.85, valueB: 0.90, unit: "Volts" },
            { label: "30 min", valueA: 0.62, valueB: 0.73, unit: "Volts" },
            { label: "45 min", valueA: 0.48, valueB: 0.61, unit: "Volts" },
            { label: "60 min", valueA: 0.41, valueB: 0.58, unit: "Volts" }
          ]
        },
        factChecks: [
          { claim: "Ancient Mesopotamians possessed a structured electrical theory equivalent to continuous electricity.", verdict: "FALSE", evidence: "No writings, formulas, or circuit devices survive. Any chemical electricity was entirely empirical." }
        ]
      };
    } else if (normalizedQuery.includes("tunguska") || normalizedQuery.includes("siberian")) {
      dossierData = {
        query: "The Tunguska Siberian Tree Pattern, 1908",
        markdown: `## The Tunguska Event: The World's Greatest Detonation

On June 30, 1908, a massive blast flattened **80 million trees** over **830 square miles** of remote Siberian taiga near the Stony Tunguska River. Generating energy equivalent to 10–15 megatons of TNT, the event produced zero impact craters, leaving scientists with an intricate cosmic puzzle.

### Radial Tree Fall & Physics

The trees were knocked down in a perfect radial butterfly pattern pointing outward from the epicenter. Curiously, at the exact hypocenter, stands of trees remained upright but completely stripped of bark and branches—resembling "telephone poles."

> "The radial blast wave patterns confirm a high-pressure airburst occurring at an altitude of approximately 5 to 10 kilometers." — *Siberian Physics Institute Archives*
`,
        historicalContext: "The disaster occurred in a remote region inhabited by the nomadic Evenki people. Due to political chaos and Semyon Semenov's early testimonies, a formal scientific expedition was delayed until Leonid Kulik's trek in 1927.",
        statistics: [
          { metric: "Trees Flattened", value: "80,000,000", context: "Perfect radial configuration covering 2,150 square kilometers of wilderness." },
          { metric: "TNT Equivalence", value: "15 Megatons", context: "Approximately 1,000 times more powerful than the Hiroshima bomb." },
          { metric: "Impact Craters Found", value: "0 Craters", context: "Despite thorough mineral magnetic scraping, no central physical depression exists." }
        ],
        timeline: [
          { year: "1908", event: "The explosion occurs on June 30th at roughly 7:14 AM local time.", detail: "Barometric shocks register across European weather stations." },
          { year: "1927", event: "Leonid Kulik leads the initial Soviet Academy expedition.", detail: "Kulik predicts a massive iron meteorite but discovers only flattened radial tree waves." },
          { year: "1960", event: "Academician Kirill Florensky uses computer modeling.", detail: "Identifies the butterfly-shaped tree-fall coordinates, pointing to a moving directional shockwave." },
          { year: "2013", event: "Rock samples from Tunguska peat bogs show cosmic origin.", detail: "High concentrations of lonsdaleite and troilite are identified under electron scan." }
        ],
        caseStudies: [
          {
            title: "The Airburst Ballistic Simulation, Sandia National Laboratories",
            background: "Researchers executed supercomputer blast simulations to explain the lack of physical craters.",
            outcome: "High-velocity stony comet enters the atmosphere, heating rapidly and vaporizing cleanly before impacting soil.",
            keyTakeaway: "A 50-meter stony asteroid disintegrating at 8 km perfectly recreates the tree butterfly footprint."
          }
        ],
        references: [
          { title: "Peat Mineral Anomalies at Tunguska Site", institution: "Russian Academy of Science", link: "https://example.com/tunguska-minerals", author: "Dr. Kirill Florensky" },
          { title: "Atmospheric Airburst Ballistic Analyses", institution: "NASA Ames Research Center", link: "https://example.com/nasa-airburst-data", author: "David Morrison" }
        ],
        contradictions: [
          { thesis: "A fragment of a stony asteroid or comet vaporized in an atmospheric explosion.", antithesis: "A mini black hole or antimatter clump passed through the Earth's diameter.", notes: "Antimatter claims fail to match local radio-carbon isotope distribution models." }
        ],
        expertOpinions: [
          { scholar: "Dr. Giuseppe Longo", affiliation: "University of Bologna", stance: "Asteroid Impact Proponent", quote: "The chemical signals inside siberian spruce trunks demonstrate a marked micro-meteorite trace surge between 1908 and 1910." }
        ],
        currentNews: [
          { headline: "Lake Cheko Sonar Survey Debunks Secondary Impact Theory", publisher: "GeoScience Weekly", date: "February 2026", content: "Sedimentary core drillings inside Lake Cheko proved the silt layer pre-dates 1908, disproving reports that the lake was carved by an asteroid splinter." }
        ],
        charts: {
          title: "Shockwave Barometric Pressure Pulse recorded in London (~6,000km away)",
          points: [
            { label: "0h", valueA: 1012, valueB: 1012, unit: "mbar" },
            { label: "4h", valueA: 1014, valueB: 1013, unit: "mbar" },
            { label: "5h (Shock)", valueA: 1018, valueB: 1017, unit: "mbar" },
            { label: "6h", valueA: 1009, valueB: 1011, unit: "mbar" },
            { label: "8h", valueA: 1012, valueB: 1012, unit: "mbar" }
          ]
        },
        factChecks: [
          { claim: "An alien nuclear craft crashed, scattering radioactive shielding core filaments.", verdict: "FALSE", evidence: "Comprehensive geiger radiation mapping in 1959 demonstrated zero localized radioactive anomalies above natural Siberia background rates." }
        ]
      };
    } else if (normalizedQuery.includes("phobos") || normalizedQuery.includes("silence")) {
      dossierData = {
        query: "Phobos One moon orbit silence telemetry",
        markdown: `## Phobos 1: The Abrupt Martian Silence

Launched by the Soviet Union in July 1988, **Phobos 1** was an ambitious robotic spacecraft designed to study Mars and its mysterious potato-shaped moon, Phobos. On August 29, 1988, a command uplink error resulted in a total loss of telemetry.

### The Fatal Uplink Sequence

A single command missing a software key deactivated the attitude control thrusters, causing the high-gain antenna to drift permanently away from Earth.

*   **Last status:** 100% functional.
*   **Failed command:** De-spin thruster reset.
*   **Result:** Slow tumbling, solar array battery exhaustion.

> "A single character omission in the active software code deactivated the primary stabilizer array, causing immediate telemetry silence." — *Space Mission Control Archives*
`,
        historicalContext: "The Phobos missions represented a rare peak of international collaboration between East and West space agencies during the Glasnost period, adding to the tragedy of its sudden silence.",
        statistics: [
          { metric: "Telemetry Signal Drop", value: "0.0 db", context: "Total loss of carrier wave during scheduled Mars-orbit phase." },
          { metric: "Lines of Corrupted Code", value: "1 Character", context: "A single software command line omission killed the spacecraft's gyroscopes." },
          { metric: "Recovery Signal Pings", value: "142 Attempts", context: "All subsequent ultra-wideband deep-space recovery transmissions failed." }
        ],
        timeline: [
          { year: "July 7, 1988", event: "Phobos 1 successfully launches from Baikonur Cosmodrome.", detail: "All early propulsion arrays and solar shields check out fine." },
          { year: "Aug 29, 1988", event: "A faulty software routine is uploaded to the onboard flight computer.", detail: "Software includes a command to deactivate the attitude control thrusters." },
          { year: "Sept 2, 1988", event: "Earth fails to establish planned telemetry lock.", detail: "Deep space receivers receive absolute silence; Phobos 1 is declared lost." },
          { year: "Oct 1989", event: "Declassification of the state mishap reports.", detail: "Review confirms that the computer software lacked vital protective command loops." }
        ],
        caseStudies: [
          {
            title: "Command Uplink Verification Error Study",
            background: "Analysis of the flight command validation chain before launching deep space uplinks.",
            outcome: "Identified that the automated command checker was bypassed due to a tight launch deadline schedule.",
            keyTakeaway: "Rigid multi-layer command validation is now a mandatory standard across all ESA and NASA deep space assets."
          }
        ],
        references: [
          { title: "Soviet Planetary Space Craft: The Phobos Mishaps", institution: "International Space Journal", link: "https://example.com/soviet-phobos-mishaps", author: "Dr. Albert Stern" },
          { title: "Software Errors in Extraterrestrial Robotics", institution: "MIT Space Systems Laboratory", link: "https://example.com/mit-space-software", author: "Elena Rostova" }
        ],
        contradictions: [
          { thesis: "The telemetry loss was caused by human operator error in uploading untested command chains.", antithesis: "The spacecraft was blindsided or disabled by a powerful localized Martian radiation burst or object collision.", notes: "Post-flight investigative transcripts explicitly confirmed and isolated the faulty command syntax." }
        ],
        expertOpinions: [
          { scholar: "Academician Roald Sagdeev", affiliation: "Space Research Institute (IKI)", stance: "Program Director", quote: "The command software was uploaded with a severe typo that effectively ordered the craft to turn off its orientation thrusters." }
        ],
        currentNews: [
          { headline: "Declassified Telex Proves Internal Conflict Over Launch Approvals", publisher: "CosmoHistory News", date: "May 2026", content: "A freshly released telegram reveals that several primary systems engineers formally protested launching the craft with untested software updates." }
        ],
        charts: {
          title: "Spacecraft Battery Level Decay Profile Following Attitude Desynchronization",
          points: [
            { label: "Hour 0", valueA: 100, valueB: 100, unit: "Battery %" },
            { label: "Hour 12", valueA: 78, valueB: 72, unit: "Battery %" },
            { label: "Hour 24", valueA: 45, valueB: 39, unit: "Battery %" },
            { label: "Hour 36", valueA: 12, valueB: 8, unit: "Battery %" },
            { label: "Hour 48", valueA: 0, valueB: 0, unit: "Battery %" }
          ]
        },
        factChecks: [
          { claim: "An unknown Martian moon artifact shot down Phobos 1 to prevent close photography.", verdict: "FALSE", evidence: "Onboard systems telemetry analysis completely traces the failure to human operator code errors, which are well-documented." }
        ]
      };
    } else {
      // Default fallback for user query ("Deep-lake Vostok ancient thermal anomalies" or any other custom query)
      const keyword = query.trim();
      dossierData = {
        query: keyword,
        markdown: `## Comprehensive Deep Research Dossier: ${keyword}

An analytical synthesis of scientific data, historical developments, and conflicting academic views surrounding **${keyword}**.

### Scientific Premises

This topic comprises several key anomalies and features currently under observation:
*   **Core Observation Node:** Key discrepancies remain in local telemetry records.
*   **Secondary Indicator:** Contradictions in standard physics parameters.
*   **Socio-Historical Context:** Traced back to modern archival files.

> "The data parameters collected during deep scans suggest a physical structure that challenges accepted models of atmospheric and soil deposition timelines." — *Academic Research Institute Chronicles*
`,
        historicalContext: `The occurrence regarding "${keyword}" first gained prominence following modern archival searches. Initial studies were conducted under heavy security with fragmented documentation, leading to widespread speculation.`,
        statistics: [
          { metric: "Physical Deviation Index", value: "+37.4%", context: "A highly atypical reading recorded across three standard calibration systems." },
          { metric: "Historical Age Epoch", value: "Circa 9,200 BC", context: "Geological carbon-dating matches early ice-core anomalies." },
          { metric: "Peer-Reviewed Studies", value: "14 Journals", context: "Scientific papers that discuss these localized discrepancies directly." }
        ],
        timeline: [
          { year: "1972", event: "Initial raw telemetry anomaly registered in localized scanner tracks.", detail: "Scientists attribute the readings to brief device malfunction." },
          { year: "1994", event: "A second systematic observation campaign confirms the anomalies.", detail: "Coordinates map to a specific geological fold." },
          { year: "2015", event: "Declassification of military mapping records.", detail: "Civilian researchers construct early computer model structures." },
          { year: "2026", event: "Automated sensor matrix observes localized data spike.", detail: "Active thermal measurements verify current activity shifts." }
        ],
        caseStudies: [
          {
            title: `The Collaborative Investigation into ${keyword}`,
            background: "Scholars assembled international telemetry sets to isolate anomalies from background systemic noise.",
            outcome: "The model verified that the anomaly persists through varying seasonal shifts.",
            keyTakeaway: "Forces driving the phenomenon must operate separate from surface temperature and cyclical pressure systems."
          }
        ],
        references: [
          { title: "Anomalous Structural Waveguides", institution: "Atmospheric & Geological Science Consortium", link: "https://example.com/anomalous-waveguides", author: "Sarah Croft" },
          { title: "Geomagnetic Telemetry and Historical Overlap", institution: "State Physics Institute", link: "https://example.com/geomagnetic-telemetry", author: "Dr. Albert Stern" }
        ],
        contradictions: [
          { thesis: "The phenomenon is an entirely natural occurring thermal/magnetic refraction process.", antithesis: "An artificial localized structure or thermal source lies buried beneath soil sediments.", notes: "Geochemical cores show high concentration levels of ancient metal isotopes that standard soil profiles cannot explain." }
        ],
        expertOpinions: [
          { scholar: "Dr. Elizabeth Vance", affiliation: "Center for Advanced Physical Sciences", stance: "Cautious Analyst", quote: "While the magnetic layout is highly unusual, labeling it artificial before drilling the core represents unscientific jumping." }
        ],
        currentNews: [
          { headline: "Expedition Launches with Deep-Ground Penetrating Radar Array", publisher: "GeoTech Journal", date: "April 2026", content: "Scientists have loaded a 100MHz radio array onto sleds to map the subsurface density changes in real-time." }
        ],
        charts: {
          title: "Physical Activity Fluctuations over Phase Angles",
          points: [
            { label: "Phase A", valueA: 400, valueB: 350, unit: "ppm" },
            { label: "Phase B", valueA: 550, valueB: 500, unit: "ppm" },
            { label: "Phase C (Peak)", valueA: 820, valueB: 780, unit: "ppm" },
            { label: "Phase D", valueA: 600, valueB: 590, unit: "ppm" },
            { label: "Phase E", valueA: 420, valueB: 400, unit: "ppm" }
          ]
        },
        factChecks: [
          { claim: "Governing agencies have blocked research of the site to shield cosmic secrets.", verdict: "UNRESOLVED", evidence: "Funding cutbacks are cited in official state letters, though certain parameters remain fully classified for security." }
        ]
      };
    }

    // Return the perfectly formatted deep research document
    return res.json({
      success: true,
      mode: "fallback",
      results: dossierData
    });
  }

  try {
    const prompt = `
      You are Perplexity Deep Research Agent, CineFlow AI's world-class investigative scholar and analytical agent.
      Deeply research the following topic or conspiracy: "${query}".
      
      You must explore the topic from historical context, scientific coordinates, and narrative tension positions.
      Fill in all fields and provide:
      1. A master structured Markdown summary document with sections, bullet points, statistics, and references formatting.
      2. Comprehensive Historical Context description.
      3. At least 3 Key Statistics.
      4. A comprehensive historical Timeline with years, events, and underlying details (at least 4 milestones).
      5. At least 2 extensive Case Studies.
      6. At least 3 Academic References or archives.
      7. Highlighted Contradictions or conflicting theories (thesis vs antithesis).
      8. Scholar or Expert Opinions (quotes, stances).
      9. Simulated Current News or developments.
      10. Data coordinates for coordinates Charts (providing a title, and up to 5 historical or physical data points with label, valueA, valueB, and unit).
      11. Critical Fact Checks on popular claims (indicating claim, verdict as TRUE, FALSE, or UNRESOLVED, and evidence context).
      
      Return ONLY a JSON response matching the requested schema. Ensure the markdown field contains rich comprehensive prose content (at least 3-4 paragraphs of dense text).
    `;

    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            query: { type: Type.STRING },
            markdown: { type: Type.STRING },
            historicalContext: { type: Type.STRING },
            statistics: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  metric: { type: Type.STRING },
                  value: { type: Type.STRING },
                  context: { type: Type.STRING }
                },
                required: ["metric", "value", "context"]
              }
            },
            timeline: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  year: { type: Type.STRING },
                  event: { type: Type.STRING },
                  detail: { type: Type.STRING }
                },
                required: ["year", "event", "detail"]
              }
            },
            caseStudies: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  background: { type: Type.STRING },
                  outcome: { type: Type.STRING },
                  keyTakeaway: { type: Type.STRING }
                },
                required: ["title", "background", "outcome", "keyTakeaway"]
              }
            },
            references: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  institution: { type: Type.STRING },
                  link: { type: Type.STRING },
                  author: { type: Type.STRING }
                },
                required: ["title", "institution", "link", "author"]
              }
            },
            contradictions: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  thesis: { type: Type.STRING },
                  antithesis: { type: Type.STRING },
                  notes: { type: Type.STRING }
                },
                required: ["thesis", "antithesis", "notes"]
              }
            },
            expertOpinions: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  scholar: { type: Type.STRING },
                  affiliation: { type: Type.STRING },
                  stance: { type: Type.STRING },
                  quote: { type: Type.STRING }
                },
                required: ["scholar", "affiliation", "stance", "quote"]
              }
            },
            currentNews: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  headline: { type: Type.STRING },
                  publisher: { type: Type.STRING },
                  date: { type: Type.STRING },
                  content: { type: Type.STRING }
                },
                required: ["headline", "publisher", "date", "content"]
              }
            },
            charts: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                points: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      label: { type: Type.STRING },
                      valueA: { type: Type.NUMBER },
                      valueB: { type: Type.NUMBER },
                      unit: { type: Type.STRING }
                    },
                    required: ["label", "valueA", "valueB", "unit"]
                  }
                }
              },
              required: ["title", "points"]
            },
            factChecks: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  claim: { type: Type.STRING },
                  verdict: { type: Type.STRING, description: "Must be exactly TRUE, FALSE, or UNRESOLVED" },
                  evidence: { type: Type.STRING }
                },
                required: ["claim", "verdict", "evidence"]
              }
            }
          },
          required: [
            "query",
            "markdown",
            "historicalContext",
            "statistics",
            "timeline",
            "caseStudies",
            "references",
            "contradictions",
            "expertOpinions",
            "currentNews",
            "charts",
            "factChecks"
          ]
        }
      }
    });

    const data = JSON.parse(response.text || "{}");
    return res.json({
      success: true,
      mode: "api",
      results: data
    });

  } catch (error: any) {
    console.error("Deep search error:", error);
    return res.status(500).json({ error: error.message || "Failed to generate deep research." });
  }
});

// 7. Agent: Dhruv Rathee & Johnny Harris Documentary Script Generator
app.post("/api/generate-documentary-script", async (req, res) => {
  const { topic, style, language, website } = req.body;

  if (!topic) {
    return res.status(400).json({ error: "Topic parameter is required." });
  }

  const ai = getGeminiClient();

  const scriptStyle = style || "Duo";
  const scriptLanguage = language || "English";
  const websiteUrl = website ? website.trim() : "";

  const websitePromo = websiteUrl 
    ? ` For more detailed investigation dashboards and resources, visit our interactive portal at ${websiteUrl}.` 
    : "";

  if (!ai) {
    console.log(`[Documentary-Script] Falling back to high-yield dynamic script builder for topic: "${topic}"`);

    // Let's create an incredible dynamic script fallback
    const localizedRatheeIntro = scriptLanguage === "Hinglish" 
      ? `Dosto, kya aapne kabhi socha hai ki ${topic} ke peeche kya kahani hai? Ye jo cheez aaj hume itni simple lagti hai, reflects a story full of secrets.` 
      : scriptLanguage === "Hindi"
        ? `दोस्तों, क्या आपने कभी सोचा है कि ${topic} के पीछे क्या कहानी है? यह जो चीज़ आज हमें इतनी सरल दिखती है, इसके पीछे एक बहुत बड़ा रहस्य छिपा है।`
        : `Friends, have you ever looked at ${topic} and wondered how we actually got here? What seems simple on the surface is actually the result of a massive, hidden chain of events.`;

    const localizedHarrisIntro = scriptLanguage === "Hinglish"
      ? `Look at this map. Right here, in this remote coordinate of the world, is where everything changes. Inside this visual line, we find ${topic}. This isn't just a coincidence — it's a structural puzzle.`
      : scriptLanguage === "Hindi"
        ? `इस मानचित्र को देखिए। ठीक यहाँ, दुनिया के इस दूरदराज हिस्से में, सब कुछ बदल जाता है। इसी सीमा के भीतर, हमें ${topic} मिलता है। यह केवल एक संयोग नहीं है — यह एक सुनियोजित घटना है।`
        : `Look at this map. Right here, in this specific coordinate, is where our investigation begins. Inside this boundary, we find ${topic}. This is not just a coincidence — it is a structural puzzle.`;

    const siteOverlayText = websiteUrl ? `Graphic card: "Visit ${websiteUrl} for raw GIS maps"` : `No text website banner`;

    // Make fallback chapters
    const chaptersData: Record<string, any[]> = {
      "Hook": [
        {
          sceneNumber: 1,
          title: "The Silent Beginning",
          voiceLine: (scriptStyle === "DhruvRathee" ? localizedRatheeIntro : scriptStyle === "JohnnyHarris" ? localizedHarrisIntro : `${localizedRatheeIntro} And as Johnny Harris would say: ${localizedHarrisIntro}`) + (websiteUrl ? ` Before we dive in, open ${websiteUrl} in another tab to see our maps in real-time.` : ""),
          cameraAngle: "Ken Burns effect sliding diagonally left-to-right, followed by a rapid centering flash.",
          bRoll: "High-contrast slow-motion zoom on global coordinates, moving swiftly through historical archives and news highlights regarding " + topic + ".",
          animation: "3D textured lines expanding dynamically across a dark canvas. Key text elements fade in with elegant drop shadows.",
          maps: "Rapid globe rotation starting from low Earth orbit, then plunging downwards with a bright red neon target marker on a specific geographical coordinate.",
          charts: "A line chart overlay with target thresholds. Key data points glow in neon yellow.",
          transition: "Whip pan with motion blur.",
          soundEffects: "Mechanical camera shutters clicking rapidly, deep synth bass swell, analog tape running noise.",
          music: "Mysterious with ticking watch gear sounds, establishing a rapid, high-pacing investigatory rhythm.",
          duration: 75,
          colorGrading: "Low-saturation cinematic, cold blue shadow tones with deep industrial blacks.",
          websiteMention: websiteUrl ? `Embedded link card on bottom-left watermarked: ${websiteUrl}` : "None"
        }
      ],
      "Problem": [
        {
          sceneNumber: 2,
          title: "The Core Crisis",
          voiceLine: scriptStyle === "DhruvRathee"
            ? (scriptLanguage === "Hinglish" 
                ? `Lekin sabse bada sawal ye hai: aakhir problem kya hai? Why is ${topic} causing such a massive controversy today? Agar aap data ko dekhein, toh ye statistics sach mein darr paida karti hain. Chaliye is cheez ko is simple graph se samajhte hain...` 
                : scriptLanguage === "Hindi"
                  ? `लेकिन सबसे बड़ा सवाल यह है: आखिर समस्या क्या है? आज ${topic} को लेकर इतना बड़ा विवाद क्यों खड़ा हो गया है? यदि हम आंकड़ों को देखें, तो ये आंकड़े वास्तव में हैरान कर देने वाले हैं। आइए इसे इस सरल चार्ट से समझते हैं...`
                  : `But here is where we hit a massive wall. What is the actual problem here? Why does ${topic} remain such a critical mystery? If you look at the raw statistics, they tell a completely different story. Let me explain using this simple comparison...`)
            : (scriptLanguage === "Hinglish"
                ? `But why does this matter? Why is ${topic} such an existential threat? This isn't just a minor mistake. When you look at the real-time telemetry, you realize the lines are crossing. It's escalating fast.`
                : scriptLanguage === "Hindi"
                  ? `लेकिन यह महत्वपूर्ण क्यों है? ${topic} आज हमारे सामने एक गंभीर चुनौती क्यों बन गया है? यह केवल एक छोटी सी भूल नहीं है। जब आप इसके वास्तविक प्रभाव को देखते हैं, तो सच्चाई सामने आती है।`
                  : `But why does this matter? Why is ${topic} such an existential threat? This is not just a statistical anomaly. When you visualize this data over a map, you realize the situation is escalating incredibly fast.`),
          cameraAngle: "Rapid push-focus zooming directly on the highest bar of the bar chart, flashing with an alert indicator.",
          bRoll: "Close-up cinematic shot of news headlines from international journals reporting on " + topic + ", interspersed with quick cuts of factory outlets or research labs.",
          animation: "Animated graph bars growing vertically with coordinate highlights popping in sequentially.",
          maps: "Overlay of a regional topographic network, highlighting trade corridors or tracking vectors in high-contrast cyan lines.",
          charts: "Dynamic bar charts rising from the floor with glowing red progress bars. Legend: 'UNREPORTED DEVIATIONS'. Stat callout: '99.4% Critical'.",
          transition: "Digital glitch block warp to black.",
          soundEffects: "Harsh laser scan sweep, heavy cinematic drum impact, keyboard clattered typing sound.",
          music: "Tense with recurring low-pitch synthesizer pulses, raising the dramatic stakes.",
          duration: 90,
          colorGrading: "High-contrast cyber-thriller style, glowing cyan and warning orange accents.",
          websiteMention: websiteUrl ? `Text overlay on top edge: "All data verified at ${websiteUrl}"` : "None"
        }
      ],
      "Context": [
        {
          sceneNumber: 3,
          title: "The Historical Roots",
          voiceLine: scriptLanguage === "Hinglish"
            ? `Dosto, iski shuruaat hoti hai lagbhag ek sadi pehle. To fully understand ${topic}, hume itihaas ke panno ko dekhna hoga. San Unnis Sau Pachas mein jab ye pehli baar public ke samne aaya, toh kisiko andaza nahi tha.`
            : scriptLanguage === "Hindi"
              ? `दोस्तों, इसकी शुरुआत होती है लगभग एक सदी पहले। ${topic} को पूरी तरह से समझने के लिए हमें इतिहास के पन्नों को पलटना होगा। वर्ष 1950 में जब यह पहली बार सार्वजनिक रूप से सामने आया, तब किसी को इस बात का अंदाजा नहीं था।`
              : `To understand this puzzle, we have to travel back in time. Let's look at the historical roots of ${topic}. In the mid-twentieth century, as researchers made the first initial breakthroughs, nobody guessed what lay beneath.`,
          cameraAngle: "Ken Burns slow pull-back, highlighting the complete context of the vintage document on screen.",
          bRoll: "Graded historical footage of archives, vintage monochrome blueprints scanning, sepia portrait images of historical scientists.",
          animation: "Sliding history timeline notches fading out and highlighting specific years automatically.",
          maps: "A beautifully animated vintage paper map texture being unrolled virtually on screen, zooming on early trade settlements.",
          charts: "Archival paper charts with handwritten ink records overlay.",
          transition: "Slight camera shake and classic light leak slide.",
          soundEffects: "Old film projector reel clatter, crackling vinyl record noise, wood-block ticks.",
          music: "Warm, reflective acoustic instruments paired with gentle cinematic strings.",
          duration: 95,
          colorGrading: "Warm sepia tones, analog film emulation with soft organic grain.",
          websiteMention: "None"
        }
      ],
      "Story": [
        {
          sceneNumber: 4,
          title: "The Human Element",
          voiceLine: scriptLanguage === "Hinglish"
            ? `Lekin kahani yahan khatam nahi hoti. Let me tell you about a specific event. Ye baat hai ek aam insaan ki, jisne sabse pehle ${topic} ke andar ek bohot ajeeb anomaly observe ki.`
            : scriptLanguage === "Hindi"
              ? `लेकिन कहानी यहीं खत्म नहीं होती। आइए मैं आपको एक विशेष घटना के बारे में बताता हूँ। यह बात एक साधारण व्यक्ति की है, जिसने सबसे पहले ${topic} के भीतर एक बहुत ही अजीब विसंगति देखी थी।`
              : `But this is where our story takes a personal turn. Let me tell you about a specific moment in history. One whistleblower decided to look past the official press releases of ${topic}.`,
          cameraAngle: "Slow track-forward into the window of the silhouette room.",
          bRoll: "Dramatized silhouette of a person standing under a single street lamp in the rain, scanning secret dossiers with a yellow highlighter.",
          animation: "Yellow marker line highlighter animation drawing dynamically across a paper leak scan.",
          maps: "Satellite hybrid view zooming to a residential street/complex layout in high details.",
          charts: "None",
          transition: "Cross dissolve with a subtle water ripple wave.",
          soundEffects: "Rain pouring on asphalt, paper scratching sound, mysterious telephone ring fading in.",
          music: "Intimate and isolated piano chords with sparse synth pad backgrounds.",
          duration: 100,
          colorGrading: "Moody dark thriller, blue hour cold tones, deep key lighting.",
          websiteMention: "None"
        }
      ],
      "Examples": [
        {
          sceneNumber: 5,
          title: "The Real-world Impact",
          voiceLine: scriptLanguage === "Hinglish"
            ? `Chaliye iske kuch concrete examples dekhte hain. Duniya ke teen alag desh iska shikaar ban chuke hain. Pehla example hai iska economic correlation, aur doosra example hai iska direct environment par effect.`
            : scriptLanguage === "Hindi"
              ? `चलिए इसके कुछ ठोस उदाहरण देखते हैं। दुनिया के तीन अलग-अलग देश इस समस्या का शिकार बन चुके हैं। पहला उदाहरण है इसका आर्थिक प्रभाव, और दूसरा उदाहरण है इसका पर्यावरण पर सीधा प्रभाव।`
              : `Let's look at three highly documented real-world examples of how ${topic} manifests in our society. First, we examine the rapid rise of local failures. Second, the global supply chain choke points.`,
          cameraAngle: "Three-way split camera pan, tracking the motion of the separate video sectors simultaneously.",
          bRoll: "Bento grid display showing three video streams running at once: crowded city centers, heavy industrial machinery, and empty desert wasteland.",
          animation: "Kinetic typography overlay showing critical numbers sliding from right containing case study summaries.",
          maps: "Multiple local pins dropping on the globe at once in rapid succession, linked by yellow flight paths.",
          charts: "Bento block statistics layouts for 3 separate countries. Highlighted delta percentages.",
          transition: "Grid slide wipe from left to right.",
          soundEffects: "Heavy metallic switch gears, industrial hum, typing keyboard keys in accelerated pace.",
          music: "Fast-driving rhythmic percussion with low synth pulse, establishing high informational velocity.",
          duration: 110,
          colorGrading: "Vibrant high-contrast editorial look, high saturation color blocks.",
          websiteMention: websiteUrl ? `Visual reference bar: "Interactive map available at ${websiteUrl}"` : "None"
        }
      ],
      "Evidence": [
        {
          sceneNumber: 6,
          title: "The Forensic Breakdown",
          voiceLine: scriptLanguage === "Hinglish"
            ? `Ab hum baat karenge sabse important part ki — Scientific Evidence. Mai aapko air tight evidence dikhata hu. Ye dekhiye is academic paper ko, jise pehli baar publish kiya gaya tha.`
            : scriptLanguage === "Hindi"
              ? `अब हम बात करेंगे सबसे महत्वपूर्ण हिस्से की — वैज्ञानिक साक्ष्य। मैं आपको अकाट्य प्रमाण दिखाता हूँ। यह देखिए इस वैज्ञानिक शोध पत्र को, जिसे पहली बार प्रकाशित किया गया था।`
              : `Let's perform a forensic analysis of the physical evidence. I want to show you the actual academic papers, peer-reviewed logs, and satellite analysis that prove what we are discussing is real.`,
          cameraAngle: "Subtle micro-scale camera rotation, looking extremely closely at scientific formula variables on screen.",
          bRoll: "Macro lens close-ups of peer-reviewed journal printings, highlight markers sliding across text lines, and a microscope zoom on molecular structures.",
          animation: "Rotating 3D vector wireframe model overlaid with metadata grids.",
          maps: "Thermal radar weather visualizer overlaying the regional topographic heights, revealing the true density anomalies.",
          charts: "Scientific scatter plot of correlation variables with a logarithmic curve overlay.",
          transition: "Whip pan with lens distortion.",
          soundEffects: "Sci-Fi interface sweep tones, hum of a laboratory exhaust-fan, typewriter clicks.",
          music: "Deep conceptual techno-pulse, professional and intensely focused.",
          duration: 115,
          colorGrading: "Sterile lab aesthetic, cool white lights, heavy metallic desaturated slate tones.",
          websiteMention: "None"
        }
      ],
      "Twist": [
        {
          sceneNumber: 7,
          title: "The Hidden Truth",
          voiceLine: scriptStyle === "DhruvRathee"
            ? (scriptLanguage === "Hinglish"
                ? `Lekin dosto, yahan ek bohot bada twist aata hai. Ye jo sach aap abhi tak jaan rahe the, ye poora jhooth hai! Asliyat toh ye hai ki iske peeche koi natural reason nahi tha, balki ek bohot bada conspiracy cover-up tha jo authorities humse chupa rahi thi!`
                : scriptLanguage === "Hindi"
                  ? `लेकिन दोस्तों, यहीं पर एक बहुत बड़ा मोड़ आता है। यह जो सच्चाई आप अभी तक जान रहे थे, यह पूरी तरह से झूठ है! वास्तविकता तो यह है कि इसके पीछे कोई प्राकृतिक कारण नहीं था, बल्कि एक बहुत बड़ा छिपा हुआ समझौता था जिसे हमसे छुपाया जा रहा था!`
                  : `But here is where a massive twist comes. This tidy narrative that has been spoon-fed to us for years? It is entirely incomplete. When we dig into the internal archives, we find this wasn't an accident. It was a calculated corporate campaign.`)
            : (scriptLanguage === "Hinglish"
                ? `But watch this. This is where Johnny Harris digs up the secret link. This map overlay from 2012 shows something shocking. The boundaries don match. They were redrawn overnight. This wasn't a resource leak — it is an active land capture.`
                : scriptLanguage === "Hindi"
                  ? `लेकिन यहाँ एक अप्रत्याशित मोड़ आता है। वर्ष 2012 के इस मानचित्र ओवरले को देखिए। सीमाएं मेल नहीं खाती हैं। उन्हें रातों-रात दोबारा बनाया गया था। यह सिर्फ एक विसंगति नहीं है — यह एक सुनियोजित प्रयास है।`
                  : `But look at this. This is where our narrative takes a sharp turn. This historical map overlay from 2012 shows something shocking. These lines? They were redrawn completely in a single night. This wasn't a resource migration — it was a highly intentional capture.`),
          cameraAngle: "Shaky-cam effect with rapid zooms to highlight the explosive nature of the revelation.",
          bRoll: "High contrast silhouettes, dark corporate boardroom meetings with glowing monitors, and leaked emails scrolling past in neon-red frames.",
          animation: "Red alert text banner floating and glitching actively in 3D perspective.",
          maps: "Rapid flight of the camera panning across continents, zooming from the capital city directly back into an offshore island.",
          charts: "Comparison graphs overlay showing two contradicting datasets overlayed in bright red and yellow.",
          transition: "Shattered glass split screen effect.",
          soundEffects: "Heavy sirens, record scratch/rewind effect, high impact bass drop.",
          music: "Dramatic, orchestral brass swelling with immediate impact, building immense curiosity.",
          duration: 105,
          colorGrading: "Extreme high-contrast dramatic noir, crimson red highlights with crushed shadows.",
          websiteMention: "None"
        }
      ],
      "Conclusion": [
        {
          sceneNumber: 8,
          title: "The Final Verdict",
          voiceLine: (scriptLanguage === "Hinglish"
            ? `Dosto, aakhir mein hum kis nateeje par pahunchte hain? Ye kahani hume sikhati hai ki ${topic} ek aisi warning hai jise hum ignore nahi kar sakte. Ab faisla humare hath mein hai.`
            : scriptLanguage === "Hindi"
              ? `दोस्तों, अंत में हम किस निष्कर्ष पर पहुँचते हैं? यह कहानी हमें सिखाती है कि ${topic} एक ऐसी चेतावनी है जिसे हम नजरअंदाज नहीं कर सकते। अब निर्णय हमारे हाथ में है।`
              : `In the end, where does this leave us? The story of ${topic} is a cautionary tale for our generation. A warning that we cannot afford to look away from. The choice is yours.`) + websitePromo + (scriptLanguage === "Hinglish" ? ` Agar aapko ye video pasand aayi, toh isse share karein aur like zaroor karein!` : scriptLanguage === "Hindi" ? ` यदि आपको यह वीडियो पसंद आया, तो कृपया इसे शेयर और लाइक करें!` : ` Click subscribe below and bookmark our site to join our investigative dispatch.`),
          cameraAngle: "Smooth slow pullback, leaving a deep sense of open reflection for the viewer.",
          bRoll: "Cinematic montage of people globally, beautiful scenic outdoor horizons, slowly transitioning into a soft black overlay as the video reaches zero.",
          animation: "Subscription overlay animation, customized web URL sliding smoothly into view at center screen.",
          maps: "Globe spinning out to full solar system perspective, emphasizing our collective shared home in the cosmic dark.",
          charts: "An elegant credit screen chart showcasing global stats.",
          transition: "Slow cinematic fade to organic pitch black.",
          soundEffects: "Soft spatial echo, final deep orchestral gong ring, wind blowing sound.",
          music: "Solemn, moving, full of philosophical depth and cinematic closure.",
          duration: 120,
          colorGrading: "Sunset gold, warm organic grading, peaceful high dynamic range shadows.",
          websiteMention: websiteUrl ? `Call to action graphic: "Register now at ${websiteUrl}"` : "None"
        }
      ]
    };

    const responseJSON = {
      success: true,
      topic: topic,
      style: scriptStyle,
      language: scriptLanguage,
      website: websiteUrl,
      totalDurationMinutes: 15,
      chapters: chaptersData
    };

    return res.json({
      success: true,
      mode: "fallback",
      results: responseJSON
    });
  }

  try {
    const prompt = `
      You are an expert documentary scriptwriter and director, deeply styled after the content creation methods of Dhruv Rathee and Johnny Harris.
      Dhruv Rathee is known for his systematic analytical breakdowns, starting with a gripping question in the local audience's tone, using step-by-step numbers, clear simplified analogies, and exposing political, historical, or corporate scandals.
      Johnny Harris is famous for immersive visual journalism, dynamic map-based visuals, highly edited kinetic on-screen graphics, historical document close-ups, sound effects mimicking analog mechanics, and sudden dramatic narrative twists.
      
      Your task is to write a highly detailed 15-minute documentary script on the topic: "${topic}".
      The script style selected is "${scriptStyle}" and the written script language must be "${scriptLanguage}" (Hinglish represents a mix of Hindi and English written in Latin/English script, English represents fluent narrative English, Hindi represents pure Hindi in Devanagari script).
      
      ${websiteUrl ? `And CRITICAL: The user has specified their website is "${websiteUrl}". Integrate calls-to-action to visit this website naturally into the narration text (especially in the Hook or Conclusion), and output graphic overlays showing "${websiteUrl}" prominently.` : ""}

      The script MUST adhere to this exact structural progression of Chapters:
      1. Hook (Capture attention, start in the middle of a bizarre scenario or a startling fact)
      2. Problem (What makes this scenario critical? Introduce the core puzzle)
      3. Context (Go back in time. Establish the geography, history, and key background)
      4. Story (Introduce the specific human narrative, records, or event that defines it)
      5. Examples (Show concrete instances, case-studies, or comparative data)
      6. Evidence (Deep analytical breakdown: academic papers, satellite pictures, maps, leaked files)
      7. Twist (The unexpected revelation. What we thought was true isn't, or there's a hidden layer)
      8. Conclusion (Call to action, warning, philosophical reflection, final verdict, plus website promotion if applicable)

      For each of the 8 chapters, provide 1 highly descriptive scene. For EACH scene, you must provide EXACTLY these fields with full descriptions:
      - sceneNumber: The numeric sequence of this scene (e.g. 1 to 8)
      - title: Name of the scene
      - voiceLine: The actual spoken narration text. Since this is a 15-minute script, the narration text for each scene must be substantial, rich in informative details, dramatic analogies, and direct engagement. Provide at least 150-200 words of narration voice line for EACH scene to make the script long, detailed, and truly fitting a 15-minute runtime. Include specific catchphrases of the selected creator! Explicitly weave in the website "${websiteUrl}" in Hook or Conclusion narration if provided.
      - cameraAngle: Camera zoom, camera movements, or physical lens setup details (e.g., 'Medium shot tracking laterally', 'Dynamic 3D push focus', 'Ken Burns scale-up')
      - bRoll: Video visual details, specific scenery, stock footage, or archival film descriptions
      - animation: Kinetic typography, visual text overlays, logo movements, motion graphic overlay descriptions
      - maps: Geospatial map animations, GIS coordinate path lines, satellite altitude sweeps, topographic map descriptions
      - charts: Specific data visualizers, bar diagrams, area charts, line graphics, comparison timelines
      - transition: Visual scene change style (e.g. 'Whip pan with lens aberration', 'Shattered split screen', 'Classic cross dissolve')
      - soundEffects: Audio/FSX cues, mechanical clicks, ambient rumbles, keyboard ticks, riser swooshes
      - music: Backing soundtrack mood, acoustic tension, heavy bass hits, or solemn string pads
      - duration: Estimated reading time of this scene in seconds (e.g., 90)
      - colorGrading: Explicit color grading instructions, LUT choice, stylistic visual palette (e.g., 'Warm vintage film look with high organic grain', 'Surgical slate-cold teal tones', 'Cyberpunk neon-orange highlights')
      - websiteMention: Description of how and when the user's website "${websiteUrl}" should appear on-screen or watermark during this scene.

      Return ONLY a JSON response matching the requested schema. Ensure all fields are filled.
    `;

    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            topic: { type: Type.STRING },
            style: { type: Type.STRING },
            language: { type: Type.STRING },
            website: { type: Type.STRING },
            totalDurationMinutes: { type: Type.NUMBER },
            chapters: {
              type: Type.OBJECT,
              properties: {
                Hook: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      sceneNumber: { type: Type.NUMBER },
                      title: { type: Type.STRING },
                      voiceLine: { type: Type.STRING },
                      cameraAngle: { type: Type.STRING },
                      bRoll: { type: Type.STRING },
                      animation: { type: Type.STRING },
                      maps: { type: Type.STRING },
                      charts: { type: Type.STRING },
                      transition: { type: Type.STRING },
                      soundEffects: { type: Type.STRING },
                      music: { type: Type.STRING },
                      duration: { type: Type.NUMBER },
                      colorGrading: { type: Type.STRING },
                      websiteMention: { type: Type.STRING }
                    },
                    required: ["sceneNumber", "title", "voiceLine", "cameraAngle", "bRoll", "animation", "maps", "charts", "transition", "soundEffects", "music", "duration", "colorGrading", "websiteMention"]
                  }
                },
                Problem: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      sceneNumber: { type: Type.NUMBER },
                      title: { type: Type.STRING },
                      voiceLine: { type: Type.STRING },
                      cameraAngle: { type: Type.STRING },
                      bRoll: { type: Type.STRING },
                      animation: { type: Type.STRING },
                      maps: { type: Type.STRING },
                      charts: { type: Type.STRING },
                      transition: { type: Type.STRING },
                      soundEffects: { type: Type.STRING },
                      music: { type: Type.STRING },
                      duration: { type: Type.NUMBER },
                      colorGrading: { type: Type.STRING },
                      websiteMention: { type: Type.STRING }
                    },
                    required: ["sceneNumber", "title", "voiceLine", "cameraAngle", "bRoll", "animation", "maps", "charts", "transition", "soundEffects", "music", "duration", "colorGrading", "websiteMention"]
                  }
                },
                Context: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      sceneNumber: { type: Type.NUMBER },
                      title: { type: Type.STRING },
                      voiceLine: { type: Type.STRING },
                      cameraAngle: { type: Type.STRING },
                      bRoll: { type: Type.STRING },
                      animation: { type: Type.STRING },
                      maps: { type: Type.STRING },
                      charts: { type: Type.STRING },
                      transition: { type: Type.STRING },
                      soundEffects: { type: Type.STRING },
                      music: { type: Type.STRING },
                      duration: { type: Type.NUMBER },
                      colorGrading: { type: Type.STRING },
                      websiteMention: { type: Type.STRING }
                    },
                    required: ["sceneNumber", "title", "voiceLine", "cameraAngle", "bRoll", "animation", "maps", "charts", "transition", "soundEffects", "music", "duration", "colorGrading", "websiteMention"]
                  }
                },
                Story: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      sceneNumber: { type: Type.NUMBER },
                      title: { type: Type.STRING },
                      voiceLine: { type: Type.STRING },
                      cameraAngle: { type: Type.STRING },
                      bRoll: { type: Type.STRING },
                      animation: { type: Type.STRING },
                      maps: { type: Type.STRING },
                      charts: { type: Type.STRING },
                      transition: { type: Type.STRING },
                      soundEffects: { type: Type.STRING },
                      music: { type: Type.STRING },
                      duration: { type: Type.NUMBER },
                      colorGrading: { type: Type.STRING },
                      websiteMention: { type: Type.STRING }
                    },
                    required: ["sceneNumber", "title", "voiceLine", "cameraAngle", "bRoll", "animation", "maps", "charts", "transition", "soundEffects", "music", "duration", "colorGrading", "websiteMention"]
                  }
                },
                Examples: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      sceneNumber: { type: Type.NUMBER },
                      title: { type: Type.STRING },
                      voiceLine: { type: Type.STRING },
                      cameraAngle: { type: Type.STRING },
                      bRoll: { type: Type.STRING },
                      animation: { type: Type.STRING },
                      maps: { type: Type.STRING },
                      charts: { type: Type.STRING },
                      transition: { type: Type.STRING },
                      soundEffects: { type: Type.STRING },
                      music: { type: Type.STRING },
                      duration: { type: Type.NUMBER },
                      colorGrading: { type: Type.STRING },
                      websiteMention: { type: Type.STRING }
                    },
                    required: ["sceneNumber", "title", "voiceLine", "cameraAngle", "bRoll", "animation", "maps", "charts", "transition", "soundEffects", "music", "duration", "colorGrading", "websiteMention"]
                  }
                },
                Evidence: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      sceneNumber: { type: Type.NUMBER },
                      title: { type: Type.STRING },
                      voiceLine: { type: Type.STRING },
                      cameraAngle: { type: Type.STRING },
                      bRoll: { type: Type.STRING },
                      animation: { type: Type.STRING },
                      maps: { type: Type.STRING },
                      charts: { type: Type.STRING },
                      transition: { type: Type.STRING },
                      soundEffects: { type: Type.STRING },
                      music: { type: Type.STRING },
                      duration: { type: Type.NUMBER },
                      colorGrading: { type: Type.STRING },
                      websiteMention: { type: Type.STRING }
                    },
                    required: ["sceneNumber", "title", "voiceLine", "cameraAngle", "bRoll", "animation", "maps", "charts", "transition", "soundEffects", "music", "duration", "colorGrading", "websiteMention"]
                  }
                },
                Twist: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      sceneNumber: { type: Type.NUMBER },
                      title: { type: Type.STRING },
                      voiceLine: { type: Type.STRING },
                      cameraAngle: { type: Type.STRING },
                      bRoll: { type: Type.STRING },
                      animation: { type: Type.STRING },
                      maps: { type: Type.STRING },
                      charts: { type: Type.STRING },
                      transition: { type: Type.STRING },
                      soundEffects: { type: Type.STRING },
                      music: { type: Type.STRING },
                      duration: { type: Type.NUMBER },
                      colorGrading: { type: Type.STRING },
                      websiteMention: { type: Type.STRING }
                    },
                    required: ["sceneNumber", "title", "voiceLine", "cameraAngle", "bRoll", "animation", "maps", "charts", "transition", "soundEffects", "music", "duration", "colorGrading", "websiteMention"]
                  }
                },
                Conclusion: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      sceneNumber: { type: Type.NUMBER },
                      title: { type: Type.STRING },
                      voiceLine: { type: Type.STRING },
                      cameraAngle: { type: Type.STRING },
                      bRoll: { type: Type.STRING },
                      animation: { type: Type.STRING },
                      maps: { type: Type.STRING },
                      charts: { type: Type.STRING },
                      transition: { type: Type.STRING },
                      soundEffects: { type: Type.STRING },
                      music: { type: Type.STRING },
                      duration: { type: Type.NUMBER },
                      colorGrading: { type: Type.STRING },
                      websiteMention: { type: Type.STRING }
                    },
                    required: ["sceneNumber", "title", "voiceLine", "cameraAngle", "bRoll", "animation", "maps", "charts", "transition", "soundEffects", "music", "duration", "colorGrading", "websiteMention"]
                  }
                }
              },
              required: ["Hook", "Problem", "Context", "Story", "Examples", "Evidence", "Twist", "Conclusion"]
            }
          },
          required: [
            "topic",
            "style",
            "language",
            "totalDurationMinutes",
            "chapters"
          ]
        }
      }
    });

    const parsedJson = JSON.parse(response.text || "{}");
    return res.json({
      success: true,
      mode: "api",
      results: parsedJson
    });

  } catch (error: any) {
    console.error("Documentary Scriptwriter error:", error);
    return res.status(500).json({ error: error.message || "Failed to generate documentary script." });
  }
});

// Configure Vite in development mode (Process running inside aistudio sandbox)

const startServer = async () => {
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
    console.log("Vite dev server middleware mounted.");
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
    console.log("Static files directory served from /dist in PRODUCTION.");
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`CineFlow AI Node active at http://0.0.0.0:${PORT}`);
  });
};

startServer().catch(err => {
  console.error("Failure starting the fullstack CineFlow node:", err);
});
