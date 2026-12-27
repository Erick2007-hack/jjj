import { GoogleGenAI } from '@google/genai';

export interface MediaBlockInput {
  mimeType: string;
  base64Data: string;
}

export interface GeneratedMenuDraft {
  name: string;
  description: string;
  price: number;
  category: string;
}

let cachedClient: GoogleGenAI | null = null;

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('La función IA aún no tiene clave configurada en Secrets.');
  }
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedClient;
}

export async function generateMenuFromMedia(params: {
  restaurantName: string;
  restaurantCategory: string;
  images: MediaBlockInput[];
  audio?: MediaBlockInput | null;
  notes?: string;
}): Promise<GeneratedMenuDraft[]> {
  const ai = getAiClient();

  const contentBlocks: Array<
    | { type: 'image'; mime_type: string; data: string }
    | { type: 'audio'; mime_type: string; data: string }
    | { type: 'text'; text: string }
  > = [];

  for (const img of params.images.slice(0, 3)) {
    contentBlocks.push({
      type: 'image',
      mime_type: img.mimeType,
      data: img.base64Data,
    });
  }

  if (params.audio && params.audio.base64Data) {
    contentBlocks.push({
      type: 'audio',
      mime_type: params.audio.mimeType,
      data: params.audio.base64Data,
    });
  }

  contentBlocks.push({
    type: 'text',
    text: [
      `Restaurante: "${params.restaurantName}" (categoría: ${params.restaurantCategory}).`,
      params.notes ? `Notas adicionales del dueño: ${params.notes}` : '',
      'Analiza las fotos y/o el audio adjunto y extrae o crea un menú digital completo en español colombiano.',
      'Si el precio aparece visible o mencionado en el audio, úsalo exactamente en pesos colombianos (COP, entero sin puntos).',
      'Si algún plato no tiene precio visible, estima un precio realista para Colombia en COP.',
      'Devuelve entre 3 y 18 platos claros, atractivos y organizados por categoría (ej. Fuertes, Entradas, Combos, Bebidas, Postres).',
    ]
      .filter(Boolean)
      .join('\n'),
  });

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    system_instruction:
      'Eres un experto diseñador de menús digitales para restaurantes en Colombia. Respondes únicamente con JSON válido siguiendo el esquema pedido.',
    input: contentBlocks,
    store: false,
    generation_config: {
      thinking_level: 'low',
    },
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            name: { type: 'string', description: 'Nombre corto y claro del plato o bebida.' },
            description: { type: 'string', description: 'Descripción apetitosa de 1 línea con ingredientes.' },
            price: { type: 'integer', description: 'Precio en pesos colombianos (COP), número entero positivo.' },
            category: { type: 'string', description: 'Categoría del menú (ej. Fuertes, Hamburguesas, Bebidas, Combos).' },
          },
          required: ['name', 'description', 'price', 'category'],
        },
      },
    },
  });

  const rawText = (interaction.output_text || '[]').trim();
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    const start = rawText.indexOf('[');
    const end = rawText.lastIndexOf(']');
    if (start !== -1 && end > start) {
      parsed = JSON.parse(rawText.slice(start, end + 1));
    } else {
      throw new Error('La IA no devolvió una lista válida de platos. Intenta con fotos más claras o un audio más corto.');
    }
  }

  if (!Array.isArray(parsed)) {
    throw new Error('Formato de menú inesperado.');
  }

  return parsed
    .map((item) => {
      const rec = item as Record<string, unknown>;
      return {
        name: String(rec.name || '').trim().slice(0, 80),
        description: String(rec.description || '').trim().slice(0, 220),
        price: Math.max(1000, Math.round(Number(rec.price || 15000) / 100) * 100),
        category: String(rec.category || 'Especiales').trim().slice(0, 40),
      };
    })
    .filter((it) => it.name.length > 0)
    .slice(0, 20);
}
