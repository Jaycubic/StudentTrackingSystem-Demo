import { mockLegalDocuments } from '../mocks/mockData';

class LegalDocumentService {
  async getAllDocuments() {
    return mockLegalDocuments;
  }

  async getDocumentByType(type) {
    const document = mockLegalDocuments.find(doc => doc.type === type);
    return document ? document.content : null;
  }

  async getDocumentById(id) {
    return mockLegalDocuments.find(doc => doc.id === parseInt(id)) || null;
  }

  async saveDocument(type, content) {
    return { message: 'Document saved (Demo Mode)', type, content };
  }

  async updateDocument(id, type, content) {
    return { message: 'Document updated (Demo Mode)', id, type, content };
  }

  async deleteDocument(id) {
    return { message: 'Document deleted (Demo Mode)', id };
  }
}

export const legalDocumentService = new LegalDocumentService();
