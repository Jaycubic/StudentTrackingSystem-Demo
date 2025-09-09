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
  ModalHeader,
  ModalCloseButton,
  ModalBody,
  ModalFooter,
  Button,
  Icon,
  Checkbox,
} from '@chakra-ui/react';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  MagnifyingGlassIcon,
  ArrowDownTrayIcon,
  ArrowUpTrayIcon, // <- fixed import
} from '@heroicons/react/24/outline';
import certificatesService from '../services/certificatesService';

// Assume a backend service for fetching certificates data; adapt as needed
// For this example, assume certificatesService also has getCertificates, getTotalCount methods

function CertificatesTable() {
  const [certificates, setCertificates] = useState([]);
  const [totalCount, setTotalCount] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [filters, setFilters] = useState({ search: '' });
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [selectedCertificates, setSelectedCertificates] = useState([]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [pdfPath, setPdfPath] = useState(null);
  const [isConfigModalOpen, setIsConfigModalOpen] = useState(false);
  const [semester, setSemester] = useState('');
  const [academicYear, setAcademicYear] = useState('');
  const [completedCertificates, setCompletedCertificates] = useState([]);

  const toast = useToast();
  const fileInputRef = useRef(null);

  const bgColor = useColorModeValue('white', 'gray.800');
  const textColor = useColorModeValue('gray.600', 'gray.300');
  const borderColor = useColorModeValue('gray.200', 'gray.600');
  const gradientBg = 'linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)';

  // Helper: format error/message and compute duration
  const formatMessageForToast = (raw) => {
    if (!raw) return 'Unknown error';
    // If axios-like error with response.data.message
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
      // Give more time for long error messages: ~90ms per char, min 4s, max 120s
      return Math.min(Math.max(4000, len * 90), 120000);
    }
    // success/info: shorter but still scale a bit with length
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
      // Use custom render so we can preserve formatting and show title nicely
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

  // Fetch data
  useEffect(() => {
    const fetchData = async () => {
      setIsLoading(true);
      try {
        // Assume certificatesService.getCertificates and getTotalCount exist
        const [certificatesData, total] = await Promise.all([
          certificatesService.getCertificates(currentPage, filters),
          certificatesService.getTotalCount(filters),
        ]);

        setCertificates(certificatesData);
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
  }, [currentPage, filters.search]); // kept same as you had

  // Handle file upload
  const handleFileUpload = async (event) => {
    const file = event.target.files[0];
    if (!file) return;

    // Client-side extension check (browser-safe)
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
      // Refetch data properly and update local state
      const [certificatesData, total] = await Promise.all([
        certificatesService.getCertificates(currentPage, filters),
        certificatesService.getTotalCount(filters),
      ]);
      setCertificates(certificatesData);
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

  // Open config modal
  const handleOpenConfigModal = () => {
    if (selectedCertificates.length === 0) {
      showToast({
        title: 'No selection',
        status: 'error',
        message: 'No certificates selected. Please select at least one certificate to generate.',
      });
      return;
    }
    setIsConfigModalOpen(true);
  };

  // Handle generate
  const handleGenerateCertificate = async () => {
    if (!semester || !academicYear) {
      showToast({
        title: 'Missing fields',
        status: 'error',
        message: 'Please enter Semester and Academic Year',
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
    setIsConfigModalOpen(false);
    try {
      const response = await certificatesService.generateCertificate(validIds, semester, academicYear);
      setPdfPath(response.path);
      showToast({
        title: 'Certificates Generated',
        status: 'success',
        message: 'The student certificates have been generated successfully',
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
                onClick={handleOpenConfigModal}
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
          </Stack>

          <Text color={textColor} fontSize="sm" mb={4}>
            Showing {certificates.length} of {totalCount} certificates
          </Text>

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
                  <Th color="white" borderColor="white">Semester 4 CGPA</Th>
                  <Th color="white" borderColor="white">Major</Th>
                  <Th color="white" borderColor="white">Minor</Th>
                  <Th color="white" borderColor="white">Disciplinary Action</Th>
                  <Th color="white" borderColor="white">Dues</Th>
                  <Th color="white" borderColor="white">Documents</Th>
                  <Th color="white" borderColor="white">Academic Integrity</Th>
                  <Th color="white" borderColor="white">Academic Monitoring & Review Committee</Th>
                  <Th color="white" borderColor="white">Program Office Comments</Th>
                </Tr>
              </Thead>
              <Tbody>
                {isLoading ? (
                  <Tr>
                    <Td colSpan={13} textAlign="center" py={8} borderColor={borderColor}>
                      <Spinner size="sm" mr={2} /> Loading...
                    </Td>
                  </Tr>
                ) : certificates.length === 0 ? (
                  <Tr>
                    <Td colSpan={13} textAlign="center" py={8} borderColor={borderColor}>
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
                      <Td borderColor={borderColor}><Text fontSize="sm" color={textColor}>{certificate.Semester4CGPA || 'N/A'}</Text></Td>
                      <Td borderColor={borderColor}><Text fontSize="sm" color={textColor}>{certificate.Major || 'N/A'}</Text></Td>
                      <Td borderColor={borderColor}><Text fontSize="sm" color={textColor}>{certificate.Minor || 'N/A'}</Text></Td>
                      <Td borderColor={borderColor}><Text fontSize="sm" color={textColor}>{certificate.DisciplinaryAction || 'N/A'}</Text></Td>
                      <Td borderColor={borderColor}><Text fontSize="sm" color={textColor}>{certificate.Dues || 'N/A'}</Text></Td>
                      <Td borderColor={borderColor}><Text fontSize="sm" color={textColor}>{certificate.Documents || 'N/A'}</Text></Td>
                      <Td borderColor={borderColor}><Text fontSize="sm" color={textColor}>{certificate.AcademicIntegrity || 'N/A'}</Text></Td>
                      <Td borderColor={borderColor}><Text fontSize="sm" color={textColor}>{certificate.AcademicMonitoringReviewCommittee || 'N/A'}</Text></Td>
                      <Td borderColor={borderColor}><Text fontSize="sm" color={textColor}>{certificate.ProgramOfficeComments || 'N/A'}</Text></Td>
                    </Tr>
                  ))
                )}
              </Tbody>
            </Table>
          </Box>

          <Flex justify="space-between" mt={4}>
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
        </Box>
      </Card>

      <input
        type="file"
        ref={fileInputRef}
        onChange={handleFileUpload}
        accept=".xls,.xlsx,.csv"
        style={{ display: 'none' }}
      />

      {/* Config Modal for Semester and Academic Year */}
      <Modal isOpen={isConfigModalOpen} onClose={() => setIsConfigModalOpen(false)}>
        <ModalOverlay />
        <ModalContent>
          <ModalHeader>Certificate Configuration</ModalHeader>
          <ModalCloseButton />
          <ModalBody>
            <Stack spacing={4}>
              <Input
                placeholder="Enter Semester (e.g., 4)"
                value={semester}
                onChange={e => setSemester(e.target.value)}
              />
              <Input
                placeholder="Enter Academic Year (e.g., 2024/2025)"
                value={academicYear}
                onChange={e => setAcademicYear(e.target.value)}
              />
            </Stack>
          </ModalBody>
          <ModalFooter>
            <Button variant="outline" onClick={() => setIsConfigModalOpen(false)}>
              Cancel
            </Button>
            <Button colorScheme="blue" onClick={handleGenerateCertificate} ml={3}>
              Generate
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </Box>
  );
}

export default CertificatesTable;
