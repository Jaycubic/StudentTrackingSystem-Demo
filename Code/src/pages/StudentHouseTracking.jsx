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
  useDisclosure,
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
  FormControl,
  FormLabel,
  useBreakpointValue,
  ButtonGroup,
  Button,
  Icon,
} from '@chakra-ui/react';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  PencilSquareIcon,
  MagnifyingGlassIcon,
  KeyIcon,
} from '@heroicons/react/24/outline';
import studentHouseTrackingService from '../services/studentHouseTrackingService';
import { userService } from '../services/userService';
import { authService } from '../services/authService';
import keyService from '../services/keyService';
import ChatbotModal from '../components/ChatbotModal';

function StudentHouseTracking() {
  const user = JSON.parse(localStorage.getItem('user'));
  const [students, setStudents] = useState([]);
  const [totalCount, setTotalCount] = useState(0);
  const [rcNames, setRcNames] = useState([]);
  const [editRcNames, setEditRcNames] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedStudent, setSelectedStudent] = useState(null);
  const [editForm, setEditForm] = useState({ RCName: '', HousingBlock: '', HouseCategory: '' });
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [keyActionStudent, setKeyActionStudent] = useState(null);
  const [keyStatus, setKeyStatus] = useState(null);
  const currentUser = authService.getCurrentUser();
  const isRC = currentUser && currentUser.role === 'RC';
  const userRcName = isRC ? currentUser.username : null;
  const [filters, setFilters] = useState({
    search: '',
    rcName: '',
    inout: '',
    noOfDays: ''
  });
  const toast = useToast();
  const { isOpen, onOpen, onClose } = useDisclosure();
  const { isOpen: isKeyModalOpen, onOpen: onKeyModalOpen, onClose: onKeyModalClose } = useDisclosure();
  const cancelRef = useRef();
  const displayMode = useBreakpointValue({ base: 'mobile', md: 'desktop' });
  const bgColor = useColorModeValue('white', 'gray.800');
  const textColor = useColorModeValue('gray.600', 'gray.300');
  const borderColor = useColorModeValue('gray.200', 'gray.600');
  const gradientBg = 'linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)';

  // NEW: IN/OUT coloring logic (IN -> green, OUT -> red, NO PUNCH/other -> blue)
  const getInOutBgColor = (inout) => {
    if (inout === 'OUT') {
      return 'red.100';
    } else if (inout === 'IN') {
      return 'green.100';
    } else {
      // covers null/undefined/empty/'NO PUNCH' etc.
      return 'blue.100';
    }
  };

  // NEW: NoOfDays coloring logic moved here (0/1 -> green, 2 -> orange, >=3 -> red)
  const getDaysBgColor = (noOfDays) => {
    if (noOfDays == null || noOfDays === '') {
      return 'inherit';
    }
    const n = Number(noOfDays);
    if (Number.isNaN(n)) return 'inherit';
    if (n === 0 || n === 1) return 'green.100';
    if (n === 2) return 'orange.100';
    if (n >= 3) return 'red.100';
    return 'inherit';
  };

  useEffect(() => {
    const fetchData = async () => {
      setIsLoading(true);
      try {
        const [studentsData, total] = await Promise.all([
          studentHouseTrackingService.getHousingDetails(currentPage, filters),
          studentHouseTrackingService.getTotalCount(filters),
        ]);
        setStudents(studentsData);
        setTotalCount(total);
        setTotalPages(Math.ceil(total / 100));
      } catch (error) {
        toast({
          title: 'Error loading data',
          description: error.message,
          status: 'error',
          duration: 3000,
        });
      } finally {
        setIsLoading(false);
      }
    };
    fetchData();
  }, [currentPage, filters]);

  useEffect(() => {
    const fetchRcNames = async () => {
      try {
        const rcNamesData = await studentHouseTrackingService.getRCNames();
        setRcNames(rcNamesData);
      } catch (error) {
        toast({
          title: 'Error loading RC names',
          description: error.message,
          status: 'error',
          duration: 3000,
        });
      }
    };
    fetchRcNames();
  }, []);

  useEffect(() => {
    const fetchEditRcNames = async () => {
      try {
        const rcNamesData = await studentHouseTrackingService.getRCNames();
        setEditRcNames(rcNamesData);
      } catch (error) {
        toast({
          title: 'Error loading RC names for edit',
          description: error.message,
          status: 'error',
          duration: 3000,
        });
      }
    };
    fetchEditRcNames();
  }, []);

  const handleEditClick = (student) => {
    setSelectedStudent(student);
    setEditForm({
      RCName: student.RCName || '',
      HousingBlock: student.HousingBlock || '',
      HouseCategory: student.HouseCategory || ''
    });
    onOpen();
  };

  const handleSubmit = async () => {
    try {
      await studentHouseTrackingService.updateStudent(selectedStudent.id, editForm);
      const updatedStudents = students.map(s =>
        s.id === selectedStudent.id ? { ...s, ...editForm } : s
      );
      setStudents(updatedStudents);
      onClose();
      toast({
        title: 'Success',
        description: 'Student updated successfully',
        status: 'success',
        duration: 2000,
      });
    } catch (error) {
      toast({
        title: 'Error',
        description: error.message,
        status: 'error',
        duration: 3000,
      });
    }
  };

  const handleKeyClick = async (student) => {
    setKeyActionStudent(student);
    try {
      const status = await keyService.getKeyStatus(student.StudentCvueNo);
      setKeyStatus(status);
      onKeyModalOpen();
    } catch (error) {
      toast({
        title: 'Error',
        description: error.message,
        status: 'error',
        duration: 3000,
      });
    }
  };

  const handleIssueKey = async () => {
    try {
      toast({
        title: 'Issuing Key',
        description: 'Sending email and saving to database...',
        status: 'info',
        duration: null,
        isClosable: false,
        render: () => (
          <Box color="white" p={3} bg="blue.500" borderRadius="md">
            <Spinner size="sm" mr={2} />
            Sending email and saving to database...
          </Box>
        ),
      });
      await keyService.issueKey(keyActionStudent.StudentCvueNo);
      toast.closeAll();
      toast({
        title: 'Success',
        description: 'Key issued and email sent successfully',
        status: 'success',
        duration: 2000,
      });
      onKeyModalClose();
    } catch (error) {
      toast.closeAll();
      toast({
        title: 'Error',
        description: error.message,
        status: 'error',
        duration: 3000,
      });
    }
  };

  const handleReturnKey = async () => {
    try {
      await keyService.returnKey(keyActionStudent.StudentCvueNo);
      toast({
        title: 'Success',
        description: 'Key returned successfully',
        status: 'success',
        duration: 2000,
      });
      onKeyModalClose();
    } catch (error) {
      toast({
        title: 'Error',
        description: error.message,
        status: 'error',
        duration: 3000,
      });
    }
  };

  const goToPreviousPage = () => {
    if (currentPage > 1) setCurrentPage(currentPage - 1);
  };

  const goToNextPage = () => {
    if (currentPage < totalPages) setCurrentPage(currentPage + 1);
  };

  return (
    <>
      <Box p={8}>
        <Card variant="outline" bg={bgColor} overflow="hidden">
          <Box px={6} py={4}>
            <Flex justify="space-between" align="center" mb={4}>
              <Box>
                <Text fontSize="2xl" fontWeight="bold" color="gray.700">
                  Student Housing
                </Text>
                <Text color={textColor} fontSize="sm">
                  Manage student housing records
                </Text>
              </Box>
              <ButtonGroup isAttached>
                <IconButton
                  icon={<ChevronLeftIcon className="h-5 w-5" />}
                  onClick={goToPreviousPage}
                  isDisabled={currentPage === 1}
                  aria-label="Previous page"
                />
                <Button minWidth="100px">
                  Page {currentPage} of {totalPages}
                </Button>
                <IconButton
                  icon={<ChevronRightIcon className="h-5 w-5" />}
                  onClick={goToNextPage}
                  isDisabled={currentPage === totalPages}
                  aria-label="Next page"
                />
              </ButtonGroup>
            </Flex>
            <Stack direction={{ base: 'column', md: 'row' }} spacing={4} mb={6}>
              <InputGroup maxW={{ md: '300px' }}>
                <InputLeftElement pointerEvents="none">
                  <MagnifyingGlassIcon className="h-5 w-5 text-gray.400" />
                </InputLeftElement>
                <Input
                  placeholder="Search students..."
                  value={filters.search}
                  onChange={e => setFilters({ ...filters, search: e.target.value })}
                />
              </InputGroup>
              <Select
                placeholder="Filter by RC Name"
                value={filters.rcName}
                onChange={e => setFilters({ ...filters, rcName: e.target.value })}
                maxW={{ md: '200px' }}
              >
                {rcNames.map(rcName => (
                  <option key={rcName} value={rcName}>{rcName}</option>
                ))}
              </Select>
              <Select
                placeholder="Filter by IN/OUT"
                value={filters.inout}
                onChange={e => setFilters({ ...filters, inout: e.target.value })}
                maxW={{ md: '200px' }}
              >
                <option value="IN">IN</option>
                <option value="OUT">OUT</option>
              </Select>
              <Select
                placeholder="Filter by No of Days"
                value={filters.noOfDays}
                onChange={e => setFilters({ ...filters, noOfDays: e.target.value })}
                maxW={{ md: '200px' }}
              >
                <option value="1">One Day</option>
                <option value="2">Two Days</option>
                <option value="3">Three Days</option>
                <option value=">3">Greater than Three Days</option>
              </Select>
            </Stack>
            <Text color={textColor} fontSize="sm" mb={4}>
              Showing {students.length} of {totalCount} students
            </Text>
          </Box>
          <Box>
            {displayMode === 'desktop' ? (
              <Box overflowX="auto" maxHeight="calc(100vh - 300px)" position="relative">
                <Table>
                  <Thead position="sticky" top={0} zIndex={1}>
                    <Tr bg={gradientBg}>
                      <Th color="white" borderColor="white">Student ID</Th>
                      <Th color="white" borderColor="white">Student Info</Th>
                      <Th color="white" borderColor="white">RC Name</Th>
                      <Th color="white" borderColor="white">Housing Block</Th>
                      <Th color="white" borderColor="white">House Category</Th>
                      <Th color="white" borderColor="white" textAlign="center">No of Days</Th>
                      <Th color="white" borderColor="white" textAlign="center">IN/OUT</Th>
                      <Th color="white" borderColor="white">Actions</Th>
                    </Tr>
                  </Thead>
                  <Tbody>
                    {isLoading ? (
                      <Tr>
                        <Td colSpan={8} textAlign="center" py={8} borderColor={borderColor}>
                          <Spinner size="sm" mr={2} /> Loading...
                        </Td>
                      </Tr>
                    ) : students.length === 0 ? (
                      <Tr>
                        <Td colSpan={8} textAlign="center" py={8} borderColor={borderColor}>
                          No students found
                        </Td>
                      </Tr>
                    ) : (
                      students.map(student => (
                        <Tr key={student.id} _hover={{ bg: 'gray.50' }}>
                          <Td borderColor={borderColor}>
                            <Text fontFamily="mono" fontSize="sm" color={textColor}>
                              {student.StudentCvueNo || 'N/A'}
                            </Text>
                          </Td>
                          <Td borderColor={borderColor}>
                            <VStack align="start" spacing={1}>
                              <Text fontWeight="medium">{student.StudentName || 'N/A'}</Text>
                              <Text fontSize="sm" color={textColor}>{student.EmailID || 'N/A'}</Text>
                            </VStack>
                          </Td>
                          <Td borderColor={borderColor}>
                            <Text fontSize="sm" color={textColor}>{student.RCName || 'N/A'}</Text>
                          </Td>
                          <Td borderColor={borderColor}>
                            <Text fontSize="sm" color={textColor}>{student.HousingBlock || 'N/A'}</Text>
                          </Td>
                          <Td borderColor={borderColor}>
                            <Text fontSize="sm" color={textColor}>{student.HouseCategory || 'N/A'}</Text>
                          </Td>
                          {/* No of Days column now uses getDaysBgColor */}
                          <Td borderColor={borderColor} textAlign="center" bg={getDaysBgColor(student.NoOfDays)}>
                            <Text fontSize="sm" color={textColor}>{student.NoOfDays != null ? student.NoOfDays : 'N/A'}</Text>
                          </Td>
                          {/* IN/OUT column now uses simplified IN/OUT coloring */}
                          <Td borderColor={borderColor} bg={getInOutBgColor(student.INOUT)} textAlign="center">
                            <Text fontSize="sm" color={textColor}>{student.INOUT || 'N/A'}</Text>
                          </Td>
                          <Td borderColor={borderColor}>
                            <HStack spacing={2}>
                              <Tooltip label="Edit student" hasArrow>
                                <IconButton
                                  icon={<PencilSquareIcon className="h-4 w-4" />}
                                  variant="ghost"
                                  colorScheme="blue"
                                  size="sm"
                                  onClick={() => handleEditClick(student)}
                                />
                              </Tooltip>
                              <Tooltip label="Manage key" hasArrow>
                                <IconButton
                                  icon={<KeyIcon className="h-4 w-4" />}
                                  variant="ghost"
                                  colorScheme="green"
                                  size="sm"
                                  onClick={() => handleKeyClick(student)}
                                />
                              </Tooltip>
                            </HStack>
                          </Td>
                        </Tr>
                      ))
                    )}
                  </Tbody>
                </Table>
              </Box>
            ) : (
              <VStack spacing={4} px={4} py={2}>
                {isLoading ? (
                  <Flex justify="center" align="center" py={8}>
                    <Spinner size="sm" mr={2} /><Text>Loading...</Text>
                  </Flex>
                ) : students.length === 0 ? (
                  <Text color={textColor}>No students found</Text>
                ) : (
                  students.map(student => (
                    <Card key={student.id} bg={bgColor} w="100%" p={4}>
                      <VStack align="start" spacing={2}>
                        <Text fontWeight="bold" fontFamily="mono">ID: {student.StudentCvueNo || 'N/A'}</Text>
                        <VStack align="start" spacing={1}>
                          <Text fontWeight="medium">{student.StudentName || 'N/A'}</Text>
                          <Text fontSize="sm" color={textColor}>{student.EmailID || 'N/A'}</Text>
                        </VStack>
                        <Text fontSize="sm">RC: {student.RCName || 'N/A'}</Text>
                        <Text fontSize="sm">Block: {student.HousingBlock || 'N/A'}</Text>
                        <Text fontSize="sm">House Category: {student.HouseCategory || 'N/A'}</Text>
                        <Text fontSize="sm">Days: {student.NoOfDays != null ? student.NoOfDays : 'N/A'}</Text>
                        <Text fontSize="sm" bg={getInOutBgColor(student.INOUT)}>
                          IN/OUT: {student.INOUT || 'N/A'}
                        </Text>
                        <HStack spacing={2}>
                          <IconButton
                            icon={<PencilSquareIcon className="h-4 w-4" />}
                            variant="outline"
                            colorScheme="blue"
                            size="sm"
                            onClick={() => handleEditClick(student)}
                          />
                          <IconButton
                            icon={<KeyIcon className="h-4 w-4" />}
                            variant="outline"
                            colorScheme="green"
                            size="sm"
                            onClick={() => handleKeyClick(student)}
                          />
                        </HStack>
                      </VStack>
                    </Card>
                  ))
                )}
              </VStack>
            )}
          </Box>
        </Card>
        <Modal isOpen={isOpen} onClose={onClose}>
          <ModalOverlay />
          <ModalContent>
            <ModalHeader>Edit Student Housing Information</ModalHeader>
            <ModalCloseButton />
            <ModalBody>
              {selectedStudent && (
                <VStack spacing={4}>
                  <Text fontWeight="bold">{selectedStudent.StudentName}</Text>
                  <FormControl>
                    <FormLabel>RC Name</FormLabel>
                    <Select
                      value={editForm.RCName}
                      onChange={e => setEditForm({ ...editForm, RCName: e.target.value })}
                      placeholder="Select RC Name"
                    >
                      {editRcNames.map(rcName => (
                        <option key={rcName} value={rcName}>{rcName}</option>
                      ))}
                    </Select>
                  </FormControl>
                  <FormControl>
                    <FormLabel>Housing Block</FormLabel>
                    <Input
                      value={editForm.HousingBlock}
                      onChange={e => setEditForm({ ...editForm, HousingBlock: e.target.value })}
                      placeholder="Enter Housing Block"
                    />
                  </FormControl>
                  <FormControl>
                    <FormLabel>House Category</FormLabel>
                    <Select
                      value={editForm.HouseCategory}
                      onChange={e => setEditForm({ ...editForm, HouseCategory: e.target.value })}
                      placeholder="Select House Category"
                    >
                      <option value="Type A">Type A</option>
                      <option value="Type B">Type B</option>
                      <option value="Type C">Type C</option>
                    </Select>
                  </FormControl>
                </VStack>
              )}
            </ModalBody>
            <ModalFooter>
              <Button variant="outline" mr={3} onClick={onClose}>
                Cancel
              </Button>
              <Button colorScheme="blue" onClick={handleSubmit}>
                Save Changes
              </Button>
            </ModalFooter>
          </ModalContent>
        </Modal>
        <Modal isOpen={isKeyModalOpen} onClose={onKeyModalClose}>
          <ModalOverlay />
          <ModalContent>
            <ModalHeader>Manage Key for {keyActionStudent?.StudentName}</ModalHeader>
            <ModalCloseButton />
            <ModalBody>
              {keyStatus?.status === 'issued' ? (
                <Text>You have already issued a key to this student on {new Date(keyStatus.issuedDate).toLocaleDateString()}. Would you like to return the key?</Text>
              ) : (
                <Text>Would you like to issue a key to this student?</Text>
              )}
            </ModalBody>
            <ModalFooter>
              <Button variant="outline" mr={3} onClick={onKeyModalClose}>
                Cancel
              </Button>
              {keyStatus?.status === 'issued' ? (
                <Button colorScheme="red" onClick={handleReturnKey}>
                  Return Key
                </Button>
              ) : (
                <Button colorScheme="green" onClick={handleIssueKey}>
                  Issue Key
                </Button>
              )}
            </ModalFooter>
          </ModalContent>
        </Modal>

      </Box >
      <ChatbotModal userId={user?.id} />
    </>
  );
}

export default StudentHouseTracking;
