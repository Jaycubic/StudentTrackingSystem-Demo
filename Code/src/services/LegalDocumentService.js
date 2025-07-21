import axios from 'axios';

const API_URL = 'https://studenttracking.in:5173/legal-documents';

class LegalDocumentService {
  async getDocumentByType(type) {
    try {
      const response = await axios.get(API_URL);
      const documents = response.data;
      const document = documents.find(doc => doc.type === type);
      return document ? document.content : null;
    } catch (error) {
      console.error(`Error fetching ${type}:`, error);
      throw error;
    }
  }
}

export const legalDocumentService = new LegalDocumentService();
