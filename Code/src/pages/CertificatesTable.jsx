import { useState, useEffect, useRef } from 'react';
import {
  Box,
  Table,
  Thead,
  Tbody,
  Tr,
  Th,
  Td,
  IconButton,
  VStack,
  Flex,
  Text,
  Card,
  useToast,
  useColorModeValue,
  Input,
  InputGroup,
  InputLeftElement,
  Stack,
  Select,
  Spinner,
  Tooltip,
  HStack,
  Modal,
  ModalOverlay,
  ModalContent,
  ModalBody,
  Button,
  Icon,
  Checkbox,
} from '@chakra-ui/react';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  MagnifyingGlassIcon,
  ArrowDownTrayIcon,
  ArrowUpTrayIcon,
} from '@heroicons/react/24/outline';
import certificatesService from '../services/certificatesService';
import ChatbotModal from '../components/ChatbotModal';


function CertificatesTable() {
  const user = JSON.parse(localStorage.getItem('user'));
  const [certificates, setCertificates] = useState([]);
  const [totalCount, setTotalCount] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [filters, setFilters] = useState({ search: '', degree: '' });
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [selectedCertificates, setSelectedCertificates] = useState([]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [pdfPath, setPdfPath] = useState(null);
  const [completedCertificates, setCompletedCertificates] = useState([]);
  const [availableDegrees, setAvailableDegrees] = useState([]);

  const toast = useToast();
  const fileInputRef = useRef(null);

  const bgColor = useColorModeValue('white', 'gray.800');
  const textColor = useColorModeValue('gray.600', 'gray.300');
  const borderColor = useColorModeValue('gray.200', 'gray.600');
  const gradientBg = 'linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)';

  // Helper: format error/message and compute duration
  const formatMessageForToast = (raw) => {
    if (!raw) return 'Unknown error';
    if (raw.response && raw.response.data && raw.response.data.message) {
      return String(raw.response.data.message);
    }
    if (typeof raw === 'string') return raw;
    if (raw.message) return String(raw.message);
    try {
      return JSON.stringify(raw, null, 2);
    } catch (e) {
      return String(raw);
    }
  };

  const computeDurationMs = (status, text) => {
    const len = (text || '').length || 0;
    if (status === 'error') {
      return Math.min(Math.max(4000, len * 90), 120000);
    }
    return Math.min(Math.max(3000, len * 50), 20000);
  };

  // Reusable toast that formats and adjusts duration based on length
  const showToast = ({ title = '', status = 'info', message = '' }) => {
    const text = formatMessageForToast(message);
    const duration = computeDurationMs(status, text);

    toast({
      duration,
      isClosable: true,
      position: 'top-right',
      render: () => (
        <Box
          borderRadius="md"
          p={3}
          boxShadow="md"
          maxW="xl"
          whiteSpace="pre-wrap"
          bg={status === 'error' ? 'red.600' : status === 'success' ? 'green.500' : 'yellow.400'}
          color={status === 'error' ? 'white' : 'black'}
        >
          <Text fontWeight="bold" mb={2}>
            {title}
          </Text>
          <Text as="pre" fontSize="sm" whiteSpace="pre-wrap" m={0}>
            {text}
          </Text>
        </Box>
      ),
    });
  };

  // Load completed from local storage
  useEffect(() => {
    const completed = JSON.parse(localStorage.getItem('completedCertificates')) || [];
    setCompletedCertificates(completed);
  }, []);

  // Fetch data and available degrees
  useEffect(() => {
    const fetchData = async () => {
      setIsLoading(true);
      try {
        const [certificatesResponse, total] = await Promise.all([
          certificatesService.getCertificates(currentPage, filters),
          certificatesService.getTotalCount(filters),
        ]);

        setCertificates(certificatesResponse.certificates);
        setAvailableDegrees(certificatesResponse.uniqueDegrees);
        setTotalCount(total);
        setTotalPages(Math.ceil(total / 100));
      } catch (error) {
        showToast({
          title: 'Error loading data',
          status: 'error',
          message: error,
        });
      } finally {
        setIsLoading(false);
      }
    };

    fetchData();
  }, [currentPage, filters.search, filters.degree]);

  // Handle file upload
  const handleFileUpload = async (event) => {
    const file = event.target.files[0];
    if (!file) return;

    const allowedExts = ['xls', 'xlsx', 'csv'];
    const nameParts = file.name.split('.');
    const ext = nameParts.length > 1 ? nameParts.pop().toLowerCase() : '';
    if (!allowedExts.includes(ext)) {
      showToast({
        title: 'Upload error',
        status: 'error',
        message: 'Only XLS, XLSX, and CSV files are allowed',
      });
      return;
    }

    setIsLoading(true);
    try {
      await certificatesService.uploadExcel(file);
      showToast({
        title: 'Success',
        status: 'success',
        message: 'File uploaded and processed successfully',
      });
      const [certificatesResponse, total] = await Promise.all([
        certificatesService.getCertificates(currentPage, filters),
        certificatesService.getTotalCount(filters),
      ]);
      setCertificates(certificatesResponse.certificates);
      setAvailableDegrees(certificatesResponse.uniqueDegrees);
      setTotalCount(total);
    } catch (error) {
      showToast({
        title: 'Upload failed',
        status: 'error',
        message: error,
      });
    } finally {
      setIsLoading(false);
      if (fileInputRef.current) fileInputRef.current.value = null;
    }
  };

  // Handle selection
  const handleSelectCertificate = (id) => {
    setSelectedCertificates(prev =>
      prev.includes(id)
        ? prev.filter(cId => cId !== id)
        : [...prev, id]
    );
  };

  const handleSelectAll = () => {
    if (selectedCertificates.length === certificates.length) {
      setSelectedCertificates([]);
    } else {
      setSelectedCertificates(certificates.map(c => c.id).filter(id => id != null));
    }
  };

  const handleSelectFirstFive = () => {
    const firstFiveIds = certificates.slice(0, 5).map(c => c.id).filter(id => id != null);
    if (selectedCertificates.length === firstFiveIds.length && firstFiveIds.every(id => selectedCertificates.includes(id))) {
      setSelectedCertificates([]);
    } else {
      setSelectedCertificates(firstFiveIds);
    }
  };

  // Handle generate
  const handleGenerateCertificates = async () => {
    if (selectedCertificates.length === 0) {
      showToast({
        title: 'No selection',
        status: 'error',
        message: 'No certificates selected. Please select at least one certificate to generate.',
      });
      return;
    }
    const validIds = selectedCertificates.filter(id => id != null && !isNaN(parseInt(id, 10)));
    if (validIds.length === 0) {
      showToast({
        title: 'Invalid selection',
        status: 'error',
        message: 'No valid certificate IDs selected',
      });
      return;
    }
    setIsGenerating(true);
    try {
      const response = await certificatesService.generateCertificate(validIds);
      setPdfPath(response.path);
      showToast({
        title: 'Certificates Generated',
        status: 'success',
        message: response.message || 'The student certificates have been generated successfully',
      });
    } catch (error) {
      showToast({
        title: 'Generation failed',
        status: 'error',
        message: error,
      });
    } finally {
      setIsGenerating(false);
    }
  };

  const handlePreviewPDF = () => {
    if (pdfPath) {
      window.open(`https://studenttracking.in:5173${pdfPath}`, '_blank');
    }
  };

  const handleDownloadPDF = () => {
    if (pdfPath) {
      const link = document.createElement('a');
      link.href = `https://studenttracking.in:5173${pdfPath}`;
      link.download = 'student_certificates.pdf';
      link.click();
    }
  };

  const handleMarkComplete = () => {
    const newCompleted = [...new Set([...completedCertificates, ...selectedCertificates])];
    localStorage.setItem('completedCertificates', JSON.stringify(newCompleted));
    setCompletedCertificates(newCompleted);
    const markedCount = selectedCertificates.length;
    setSelectedCertificates([]);
    setPdfPath(null);
    showToast({
      title: 'Marked as Complete',
      status: 'success',
      message: `${markedCount} certificates marked as complete`,
    });
  };

  const triggerFileInput = () => fileInputRef.current?.click();

  return (
    <>
      <Box p={8}>
        {isGenerating && (
          <Modal isOpen={isGenerating} isCentered closeOnOverlayClick={false}>
            <ModalOverlay bg="rgba(0, 0, 0, 0.6)" />
            <ModalContent bg="transparent" boxShadow="none">
              <ModalBody textAlign="center">
                <Spinner size="xl" />
                <Text mt={4}>Generating Certificates, please wait...</Text>
              </ModalBody>
            </ModalContent>
          </Modal>
        )}
        <Card variant="outline" bg={bgColor} overflow="hidden">
          <Box px={6} py={4}>
            <Flex justify="space-between" align="center" mb={4}>
              <Box>
                <Text fontSize="2xl" fontWeight="bold" color="gray.700">
                  Deans Roll of Honour Certificates
                </Text>
                <Text color={textColor} fontSize="sm">
                  Manage certificate data and generate certificates
                </Text>
              </Box>
              <HStack>
                <Button
                  leftIcon={<ArrowUpTrayIcon className="h-5 w-5" />}
                  colorScheme="teal"
                  onClick={triggerFileInput}
                >
                  Import
                </Button>
                <Button
                  colorScheme="blue"
                  onClick={handleGenerateCertificates}
                  isDisabled={selectedCertificates.length === 0}
                >
                  Generate Certificates
                </Button>
                {pdfPath && (
                  <>
                    <Button colorScheme="teal" onClick={handlePreviewPDF}>
                      Preview
                    </Button>
                    <IconButton
                      icon={<ArrowDownTrayIcon className="h-5 w-5" />}
                      colorScheme="green"
                      onClick={handleDownloadPDF}
                      aria-label="Download PDF"
                    />
                  </>
                )}
                <Button
                  colorScheme="green"
                  onClick={handleMarkComplete}
                  isDisabled={selectedCertificates.length === 0}
                >
                  Mark Complete
                </Button>
              </HStack>
            </Flex>

            <Stack direction={{ base: 'column', md: 'row' }} spacing={4} mb={6}>
              <InputGroup maxW={{ md: '300px' }}>
                <InputLeftElement pointerEvents="none">
                  <MagnifyingGlassIcon className="h-5 w-5" />
                </InputLeftElement>
                <Input
                  placeholder="Search student name..."
                  value={filters.search}
                  onChange={e => setFilters({ ...filters, search: e.target.value })}
                />
              </InputGroup>
              <Select
                placeholder="Filter by Degree"
                value={filters.degree}
                onChange={e => setFilters({ ...filters, degree: e.target.value })}
                maxW={{ md: '300px' }}
              >
                {availableDegrees.map(degree => (
                  <option key={degree} value={degree}>{degree}</option>
                ))}
              </Select>
            </Stack>

            <Text color={textColor} fontSize="sm" mb={4}>
              Showing {certificates.length} of {totalCount} certificates
            </Text>

            <Flex justify="space-between" mb={4}>
              <Button
                leftIcon={<ChevronLeftIcon className="h-5 w-5" />}
                onClick={() => setCurrentPage(p => Math.max(p - 1, 1))}
                isDisabled={currentPage === 1}
              >
                Previous
              </Button>
              <Text>Page {currentPage} of {totalPages}</Text>
              <Button
                rightIcon={<ChevronRightIcon className="h-5 w-5" />}
                onClick={() => setCurrentPage(p => Math.min(p + 1, totalPages))}
                isDisabled={currentPage === totalPages}
              >
                Next
              </Button>
            </Flex>

            <Box overflowX="auto" maxHeight="calc(100vh - 300px)">
              <Table>
                <Thead position="sticky" top={0} zIndex={1}>
                  <Tr bg={gradientBg}>
                    <Th color="white" borderColor="white">
                      <HStack spacing={2}>
                        <Checkbox
                          isChecked={selectedCertificates.length === certificates.length && certificates.length > 0}
                          onChange={handleSelectAll}
                        />
                        <Button size="xs" onClick={handleSelectAll} colorScheme="whiteAlpha">
                          All
                        </Button>
                        <Button size="xs" onClick={handleSelectFirstFive} colorScheme="whiteAlpha">
                          First 5
                        </Button>
                      </HStack>
                    </Th>
                    <Th color="white" borderColor="white">Rank</Th>
                    <Th color="white" borderColor="white">Student Num</Th>
                    <Th color="white" borderColor="white">Name</Th>
                    <Th color="white" borderColor="white">Degree</Th>
                    <Th color="white" borderColor="white">AcademicYear</Th>
                    <Th color="white" borderColor="white">Semester</Th>
                    <Th color="white" borderColor="white">Dean</Th>
                    <Th color="white" borderColor="white">Gender</Th>
                    <Th color="white" borderColor="white">Date</Th>
                    <Th color="white" borderColor="white">Design</Th>
                  </Tr>
                </Thead>
                <Tbody>
                  {isLoading ? (
                    <Tr>
                      <Td colSpan={11} textAlign="center" py={8} borderColor={borderColor}>
                        <Spinner size="sm" mr={2} /> Loading...
                      </Td>
                    </Tr>
                  ) : certificates.length === 0 ? (
                    <Tr>
                      <Td colSpan={11} textAlign="center" py={8} borderColor={borderColor}>
                        No certificates found
                      </Td>
                    </Tr>
                  ) : (
                    certificates.map(certificate => (
                      <Tr
                        key={certificate.id}
                        _hover={{ bg: 'gray.50' }}
                        bg={completedCertificates.includes(certificate.id) ? 'green.50' : 'inherit'}
                      >
                        <Td borderColor={borderColor}>
                          <Checkbox
                            isChecked={selectedCertificates.includes(certificate.id)}
                            onChange={() => handleSelectCertificate(certificate.id)}
                          />
                        </Td>
                        <Td borderColor={borderColor}><Text fontSize="sm" color={textColor}>{certificate.Rank || 'N/A'}</Text></Td>
                        <Td borderColor={borderColor}><Text fontSize="sm" color={textColor}>{certificate.StudentNum || 'N/A'}</Text></Td>
                        <Td borderColor={borderColor}><Text fontSize="sm" color={textColor}>{certificate.Name || 'N/A'}</Text></Td>
                        <Td borderColor={borderColor}><Text fontSize="sm" color={textColor}>{certificate.Degree || 'N/A'}</Text></Td>
                        <Td borderColor={borderColor}><Text fontSize="sm" color={textColor}>{certificate.AcademicYear || 'N/A'}</Text></Td>
                        <Td borderColor={borderColor}><Text fontSize="sm" color={textColor}>{certificate.Semester || 'N/A'}</Text></Td>
                        <Td borderColor={borderColor}><Text fontSize="sm" color={textColor}>{certificate.Dean || 'N/A'}</Text></Td>
                        <Td borderColor={borderColor}><Text fontSize="sm" color={textColor}>{certificate.Gender || 'N/A'}</Text></Td>
                        <Td borderColor={borderColor}><Text fontSize="sm" color={textColor}>{certificate.Date || 'N/A'}</Text></Td>
                        <Td borderColor={borderColor}><Text fontSize="sm" color={textColor}>{certificate.Design || 'N/A'}</Text></Td>
                      </Tr>
                    ))
                  )}
                </Tbody>
              </Table>
            </Box>
          </Box>
        </Card>
        <input
          type="file"
          ref={fileInputRef}
          onChange={handleFileUpload}
          accept=".xls,.xlsx,.csv"
          style={{ display: 'none' }}
        />
      </Box>
      <ChatbotModal userId={user?.id} />
    </>
  );
}

export default CertificatesTable;
