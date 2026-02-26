class CounterService {
  async getCounters() {
    return [
      { id: 1, name: 'Counter 1', department: 'Administration' },
      { id: 2, name: 'Counter 2', department: 'Student Affairs' }
    ];
  }

  async createCounter(counterData) {
    return { message: 'Counter created (Demo Mode)', counter: counterData };
  }

  async getCounterById(id) {
    return { id, name: `Counter ${id}`, department: 'Demo Dept' };
  }

  async updateCounter(id, counterData) {
    return { message: 'Counter updated (Demo Mode)' };
  }

  async deleteCounter(id) {
    return { message: 'Counter deleted (Demo Mode)' };
  }
}

export const counterService = new CounterService();
