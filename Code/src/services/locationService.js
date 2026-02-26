import { mockLocations } from '../mocks/mockData';

class LocationService {
  async getLocations() {
    return mockLocations;
  }

  async getLocationById(id) {
    return mockLocations.find(l => l.id === parseInt(id)) || null;
  }

  async createLocation(locationData) {
    return { message: 'Location created (Demo Mode)', location: locationData };
  }

  async updateLocation(id, locationData) {
    return { message: 'Location updated (Demo Mode)' };
  }

  async deleteLocation(id) {
    return { message: 'Location deleted (Demo Mode)' };
  }
}

export const locationService = new LocationService();
