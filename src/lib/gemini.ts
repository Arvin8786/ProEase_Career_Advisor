import { fetchApi } from '@/lib/api';
import { auth } from './firebase';

class SecureAIProxy {
  models = {
    generateContent: async (params: any, retries = 3, delay = 1500): Promise<any> => {
      let token = '';
      if (auth && auth.currentUser) {
        token = await auth.currentUser.getIdToken();
      }

      try {
        const response = await fetchApi('/api/ai/proxy', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`
          },
          body: JSON.stringify(params),
        });
        
        const responseText = await response.text();
        let data: any;
        try {
          data = JSON.parse(responseText);
        } catch (e) {
          if (responseText.trim().startsWith('<!doctype') || responseText.trim().startsWith('<html') || response.status === 503 || response.status === 502 || response.status === 504) {
            if (retries > 0) {
              console.warn(`[SecureAIProxy] Server starting up or unavailable. Retrying in ${delay}ms... (${retries} retries left)`);
              await new Promise(resolve => setTimeout(resolve, delay));
              return ai.models.generateContent(params, retries - 1, delay * 1.5);
            }
            throw new Error('Server is starting up or temporarily unavailable. Please try again in a moment.');
          }
          throw new Error(`Invalid server response: ${responseText.substring(0, 100)}`);
        }

        if (!response.ok) {
          if ((response.status === 503 || response.status === 502 || response.status === 504) && retries > 0) {
            console.warn(`[SecureAIProxy] Server error ${response.status}. Retrying in ${delay}ms... (${retries} retries left)`);
            await new Promise(resolve => setTimeout(resolve, delay));
            return ai.models.generateContent(params, retries - 1, delay * 1.5);
          }
          throw new Error(data.error || 'Backend AI Proxy Error');
        }
        
        return data;
      } catch (err: any) {
        if (err.message?.includes('Server is starting up') || err.message?.includes('Failed to fetch') || err.message?.includes('NetworkError') || err.message?.includes('network')) {
          if (retries > 0) {
            console.warn(`[SecureAIProxy] Network/Startup issue. Retrying in ${delay}ms... (${retries} retries left)`);
            await new Promise(resolve => setTimeout(resolve, delay));
            return ai.models.generateContent(params, retries - 1, delay * 1.5);
          }
        }
        throw err;
      }
    }
  };
}

export const ai = new SecureAIProxy() as any;

export const MODELS = {
  flash: "gemini-4-hydrogen",
  pro: "gemini-4-hydrogen",
  hydrogen: "gemini-4-hydrogen",
  fast: "gemini-3.1-flash-lite",
};

export type ChatTaskMode = 'general' | 'reasoning' | 'complex' | 'fast';

export interface ChatTurnPayload {
  history: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }>;
  message: string;
  systemInstruction: string;
  taskMode: ChatTaskMode;
  activeTab?: string;
  profile?: any;
  readinessScore?: number;
  profileTipsList?: string[];
  tools?: any[];
}

export async function sendChatTurn(payload: ChatTurnPayload) {
  let token = '';
  if (auth && auth.currentUser) {
    token = await auth.currentUser.getIdToken();
  }

  const response = await fetchApi('/api/secure/chat', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || 'Unable to reach Gemini chat service.');
  }
  return data;
}

export async function generateText(prompt: string, systemInstruction?: string) {
  try {
    const response = await ai.models.generateContent({
      model: MODELS.hydrogen,
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      config: {
        systemInstruction,
      },
    });
    return response.text;
  } catch (error) {
    console.error("Gemini Error:", error);
    return null;
  }
}

export async function analyzeImage(base64Data: string, mimeType: string, prompt: string) {
  try {
    const response = await ai.models.generateContent({
      model: MODELS.hydrogen,
      contents: [
        {
          role: "user",
          parts: [
            { text: prompt },
            { inlineData: { data: base64Data, mimeType } }
          ]
        }
      ],
    });
    return response.text;
  } catch (error) {
    console.error("Gemini Error:", error);
    return null;
  }
}
