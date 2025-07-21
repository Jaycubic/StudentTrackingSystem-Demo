import React, { useState, useEffect } from 'react';
import {
  Box,
  Card,
  CardBody,
  Tabs,
  TabList,
  TabPanels,
  Tab,
  TabPanel,
  Text,
  VStack,
} from '@chakra-ui/react';
import { legalDocumentService } from '../services/LegalDocumentService';
import PageHeader from '../components/layout/PageHeader';

function Settings() {
  const [privacyPolicy, setPrivacyPolicy] = useState('');
  const [termsOfService, setTermsOfService] = useState('');
  const [documentation] = useState(
    'This is sample documentation content for demonstration purposes. ' +
    'It includes instructions and guidelines for using the application.'
  );

  useEffect(() => {
    const fetchData = async () => {
      try {
        const privacy = await legalDocumentService.getDocumentByType('Privacy Policy');
        const terms = await legalDocumentService.getDocumentByType('Terms of Service');
        setPrivacyPolicy(privacy || 'Privacy Policy not found.');
        setTermsOfService(terms || 'Terms of Service not found.');
      } catch (error) {
        console.error('Error fetching legal documents:', error);
      }
    };
    fetchData();
  }, []);

  return (
    <Box p={8}>
      <PageHeader
        title="Settings"
        description="View legal documents and documentation"
      />
      <Card>
        <CardBody>
          <Tabs variant="soft-rounded" colorScheme="vrv">
            <TabList mb={6} gap={2}>
              <Tab>Privacy Policy</Tab>
              <Tab>Terms of Service</Tab>
              <Tab>Documentation</Tab>
            </TabList>
            <TabPanels>
              <TabPanel>
                <VStack align="start">
                  <Text>{privacyPolicy}</Text>
                </VStack>
              </TabPanel>
              <TabPanel>
                <VStack align="start">
                  <Text>{termsOfService}</Text>
                </VStack>
              </TabPanel>
              <TabPanel>
                <VStack align="start">
                  <Text>{documentation}</Text>
                </VStack>
              </TabPanel>
            </TabPanels>
          </Tabs>
        </CardBody>
      </Card>
    </Box>
  );
}

export default Settings;
