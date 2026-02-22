// pages/StudentInfoTable.jsx
import React, { useState, useEffect, useRef } from 'react';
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
  InputRightElement,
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
  Image,
  Icon,
  Popover,
  PopoverTrigger,
  PopoverContent,
  PopoverArrow,
  PopoverBody,
  Portal,
  Checkbox,
  Skeleton,
} from '@chakra-ui/react';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  PencilSquareIcon,
  MagnifyingGlassIcon,
  UserIcon,
  CameraIcon,
  FunnelIcon,
  XMarkIcon,
} from '@heroicons/react/24/outline';
import { TableVirtuoso } from 'react-virtuoso';
import studentInfoService from '../services/studentInfoService';
import { format } from 'date-fns';
import ChatbotModal from '../components/ChatbotModal';

// Shimmer Animation
const Shimmer = () => (
  <Box
    position="absolute"
    top={0}
    left="-150%"
    height="100%"
    width="150%"
    background="linear-gradient(90deg, transparent, rgba(255,255,255,0.4), transparent)"
    animation="shimmer 2s infinite"
  />
);

const SkeletonRow = () => (
  <Tr>
    {[...Array(8)].map((_, i) => (
      <Td key={i} borderColor="gray.200">
        <Box position="relative" overflow="hidden" borderRadius="md">
          <Skeleton height="20px" />
          <Shimmer />
        </Box>
      </Td>
    ))}
  </Tr>
);

const SkeletonMobileCard = () => (
  <Card p={4} mb={4}>
    <VStack align="start" spacing={3}>
      <Skeleton height="16px" width="70%" />
      <Skeleton height="14px" width="60%" />
      <Skeleton height="14px" width="80%" />
      <Skeleton height="14px" width="50%" />
      <Skeleton height="14px" width="40%" />
      <Skeleton height="14px" width="60%" />
      <Skeleton height="14px" width="50%" />
      <Skeleton height="32px" width="40px" borderRadius="full" />
    </VStack>
  </Card>
);

function StudentInfoTable() {
  const user = JSON.parse(localStorage.getItem('user'));
  const [students, setStudents] = useState([]);
  const [totalCount, setTotalCount] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedStudent, setSelectedStudent] = useState(null);
  const [editForm, setEditForm] = useState({ id: '', HomeTown: '', ContactNo: '' });
  const [globalFilters, setGlobalFilters] = useState({ search: '' });
  const initialColumnFilters = {
    gender: [], batch: [], rcName: [],
  };
  const [columnFilters, setColumnFilters] = useState(initialColumnFilters);
  const [sortField, setSortField] = useState('');
  const [sortDir, setSortDir] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [modalStudent, setModalStudent] = useState(null);
  const [photoError, setPhotoError] = useState(false);
  const [photoUrl, setPhotoUrl] = useState(null);
  const [loadingFilters, setLoadingFilters] = useState({});
  const [searchInput, setSearchInput] = useState('');

  const toast = useToast();
  const { isOpen, onOpen, onClose } = useDisclosure();
  const displayMode = useBreakpointValue({ base: 'mobile', md: 'desktop' });
  const fileInputRef = useRef(null);

  const bgColor = useColorModeValue('white', 'gray.800');
  const textColor = useColorModeValue('gray.600', 'gray.300');
  const borderColor = useColorModeValue('gray.200', 'gray.600');
  const gradientBg = 'linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)';
  const titleColor = useColorModeValue('gray.700', 'white');
  const hoverBg = useColorModeValue('gray.50', 'gray.700');

  const filterableColumns = ['gender', 'batch', 'rcName'];
  const hasFilters = Object.values(columnFilters).some(arr => arr.length > 0);

  // Debounced search
  useEffect(() => {
    const timer = setTimeout(() => {
      setGlobalFilters(prev => ({ ...prev, search: searchInput }));
    }, 500);
    return () => clearTimeout(timer);
  }, [searchInput]);

  // Reset page to 1 when filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [globalFilters, columnFilters, sortField, sortDir]);

  // Fetch data with all filters
  useEffect(() => {
    const fetchData = async () => {
      setIsLoading(true);
      try {
        const backendFilters = { ...globalFilters };
        for (const col in columnFilters) {
          if (columnFilters[col].length > 0) {
            backendFilters[col] = columnFilters[col].join(',');
          }
        }
        const [studentsData, total] = await Promise.all([
          studentInfoService.getStudents(currentPage, backendFilters, sortField, sortDir),
          studentInfoService.getTotalCount(backendFilters),
        ]);
        console.log('Fetched students data:', studentsData); // Debug log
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
        setLoadingFilters({});
      }
    };

    fetchData();
  }, [currentPage, globalFilters, columnFilters, sortField, sortDir]);

  // Handle edit click
  const handleEditClick = (student) => {
    console.log('Selected student:', student); // Debug log
    setSelectedStudent(student);
    setEditForm({
      id: student.id || '',
      HomeTown: student.HomeTown || '',
      ContactNo: student.ContactNo || ''
    });
    onOpen();
  };

  // Handle form submit
  const handleSubmit = async () => {
    console.log('Submitting update for student ID:', selectedStudent?.id, 'with data:', editForm); // Debug log
    try {
      if (!selectedStudent?.id || isNaN(selectedStudent.id)) {
        throw new Error('Invalid or missing student ID');
      }
      await studentInfoService.updateStudent(selectedStudent.id, editForm);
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
      console.error('Update error:', error);
      toast({
        title: 'Error',
        description: error.message,
        status: 'error',
        duration: 3000,
      });
    }
  };

  // Handle modal open
  const handleModalOpen = async (student) => {
    setModalStudent(student);
    setPhotoError(false);
    setPhotoUrl(null);
    try {
      if (student.Photo) {
        const url = await studentInfoService.getStudentPhoto(student.Photo);
        setPhotoUrl(url);
      } else {
        toast({
          title: 'Info',
          description: 'No Photo Available',
          status: 'info',
          duration: 3000,
        });
      }
    } catch (error) {
      setPhotoError(true);
      toast({
        title: 'Info',
        description: 'No Photo Available',
        status: 'info',
        duration: 3000,
      });
    }
    setIsModalOpen(true);
  };

  // Handle modal close
  const handleModalClose = () => {
    setIsModalOpen(false);
    setModalStudent(null);
    setPhotoError(false);
    setPhotoUrl(null);
  };

  // Handle photo upload
  const handlePhotoUpload = async (event) => {
    const file = event.target.files[0];
    if (!file) return;

    if (file.size > 1024 * 1024) {
      toast({
        title: 'Error',
        description: 'Image size should be less than 1MB',
        status: 'error',
        duration: 3000,
      });
      return;
    }

    try {
      await studentInfoService.uploadStudentPhoto(modalStudent.Photo, file);
      const newPhotoUrl = await studentInfoService.getStudentPhoto(modalStudent.Photo);
      setPhotoUrl(newPhotoUrl);
      setPhotoError(false);
      toast({
        title: 'Success',
        description: 'Photo uploaded successfully',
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

  // Trigger file input click
  const triggerFileInput = () => {
    fileInputRef.current.click();
  };

  // Format date
  const formatDate = date => {
    try {
      return format(new Date(date), 'MMM dd, yyyy');
    } catch {
      return 'N/A';
    }
  };

  // Pagination handlers
  const goToPreviousPage = () => {
    if (currentPage > 1) setCurrentPage(currentPage - 1);
  };

  const goToNextPage = () => {
    if (currentPage < totalPages) setCurrentPage(currentPage + 1);
  };

  const handleCheckboxChange = (column, val, isChecked) => {
    setLoadingFilters(prev => ({
      ...prev,
      [column]: { ...prev[column], [val || 'blank']: true }
    }));

    setColumnFilters(prev => {
      const current = [...(prev[column] || [])];
      if (isChecked) {
        if (!current.includes(val || '')) current.push(val || '');
      } else {
        const index = current.indexOf(val || '');
        if (index > -1) current.splice(index, 1);
      }
      return { ...prev, [column]: current };
    });
  };

  const handleSort = (column, dir) => {
    setSortField(column);
    setSortDir(dir);
  };

  const FilterPopoverContent = ({ column }) => {
    const [filterText, setFilterText] = useState('');
    const [filteredValues, setFilteredValues] = useState([]);
    const [blanksMatch, setBlanksMatch] = useState(true);

    useEffect(() => {
      const lcFilter = filterText.toLowerCase();
      setBlanksMatch(filterText === '' || '(blank)'.toLowerCase().includes(lcFilter));

      const timer = setTimeout(async () => {
        try {
          const vals = await studentInfoService.getUnique(column, filterText);
          const sorted = vals.sort((a, b) => ('' + a).localeCompare('' + b));
          setFilteredValues(sorted);
        } catch (error) {
          console.error(`Error fetching filtered unique for ${column}:`, error);
        }
      }, 300);

      return () => clearTimeout(timer);
    }, [filterText, column]);

    const handleSelectAll = () => {
      const loadObj = filteredValues.reduce((acc, val) => ({ ...acc, [val]: true }), {});
      if (blanksMatch) loadObj['blank'] = true;
      setLoadingFilters(prev => ({ ...prev, [column]: loadObj }));
      const fullFiltered = filteredValues.map(val => '' + val);
      if (blanksMatch) fullFiltered.push('');
      setColumnFilters(prev => ({ ...prev, [column]: fullFiltered }));
    };

    const handleClear = () => {
      const current = columnFilters[column] || [];
      const loadObj = current.reduce((acc, val) => ({ ...acc, [val || 'blank']: true }), {});
      setLoadingFilters(prev => ({ ...prev, [column]: loadObj }));
      setColumnFilters(prev => ({ ...prev, [column]: [] }));
    };

    return (
      <VStack align="stretch" spacing={2}>
        <Button size="sm" onClick={() => handleSort(column, 'asc')}>Sort A to Z</Button>
        <Button size="sm" onClick={() => handleSort(column, 'desc')}>Sort Z to A</Button>
        <Text fontSize="sm" fontWeight="bold">Filter by values</Text>
        <Input placeholder="Search" size="sm" value={filterText} onChange={e => setFilterText(e.target.value)} />
        <Flex justify="space-between" align="center">
          <Button variant="link" size="sm" onClick={handleSelectAll}>Select all</Button>
          <Button variant="link" size="sm" onClick={handleClear}>Clear</Button>
          <Text fontSize="sm">{filteredValues.length + (blanksMatch ? 1 : 0)}</Text>
        </Flex>
        <Box height="150px" overflowY="auto" border="1px solid" borderColor="gray.200" borderRadius="md" p={1}>
          {blanksMatch && (
            <Flex align="center" p={1}>
              <Checkbox isChecked={columnFilters[column]?.includes('')} onChange={e => handleCheckboxChange(column, '', e.target.checked)}>
                (Blanks)
              </Checkbox>
              {loadingFilters[column]?.['blank'] && <Spinner size="xs" ml="auto" />}
            </Flex>
          )}
          {filteredValues.map(val => (
            <Flex key={val} align="center" p={1}>
              <Checkbox isChecked={columnFilters[column]?.includes(val)} onChange={e => handleCheckboxChange(column, val, e.target.checked)}>
                {val}
              </Checkbox>
              {loadingFilters[column]?.[val] && <Spinner size="xs" ml="auto" />}
            </Flex>
          ))}
        </Box>
      </VStack>
    );
  };

  const renderFilterPopover = (column) => (
    <Popover placement="bottom-end">
      <PopoverTrigger>
        <IconButton icon={<FunnelIcon className="h-4 w-4" />} variant="ghost" size="sm" aria-label={`Filter ${column}`} />
      </PopoverTrigger>
      <Portal>
        <PopoverContent>
          <PopoverArrow />
          <PopoverBody>
            <FilterPopoverContent column={column} />
          </PopoverBody>
        </PopoverContent>
      </Portal>
    </Popover>
  );

  if (isLoading) {
    return (
      <Box p={8}>
        <Card variant="outline" bg={bgColor} overflow="hidden">
          <Box px={6} py={4}>
            <Flex justify="space-between" align="center" mb={4}>
              <Box>
                <Skeleton height="32px" width="280px" mb={2} />
                <Skeleton height="20px" width="200px" />
              </Box>
              <Skeleton height="40px" width="200px" borderRadius="md" />
            </Flex>
            <HStack spacing={2} mb={4}>
              <InputGroup maxW="300px">
                <InputLeftElement pointerEvents="none">
                  <MagnifyingGlassIcon className="h-5 w-5 text-gray.400" />
                </InputLeftElement>
                <Skeleton height="40px" flex="1" />
              </InputGroup>
            </HStack>
            <Skeleton height="20px" width="180px" />
          </Box>
          <Box overflowX="auto">
            <Table>
              <Thead>
                <Tr bg={gradientBg}>
                  {[...Array(8)].map((_, i) => (
                    <Th key={i} color="white">
                      <Skeleton height="20px" width="80%" />
                    </Th>
                  ))}
                </Tr>
              </Thead>
              <Tbody>
                {[...Array(8)].map((_, i) => (
                  <SkeletonRow key={i} />
                ))}
              </Tbody>
            </Table>
          </Box>
        </Card>
      </Box>
    );
  }

  return (
    <>
      <Box p={8}>
        <style jsx>{`
          @keyframes shimmer {
            0% { transform: translateX(-150%); }
            100% { transform: translateX(150%); }
          }
        `}</style>

        <Card variant="outline" bg={bgColor} overflow="hidden">
          <Box px={6} py={4}>
            {/* Header */}
            <Flex justify="space-between" align="center" mb={4}>
              <Box>
                <Text fontSize="2xl" fontWeight="bold" color={titleColor}>
                  Student Information
                </Text>
                <Text color={textColor} fontSize="sm">
                  Manage student records and information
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

            {/* Controls */}
            <Flex justify="space-between" align="center" mb={4}>
              <HStack spacing={2}>
                <InputGroup maxW="300px">
                  <InputLeftElement pointerEvents="none">
                    <MagnifyingGlassIcon className="h-5 w-5 text-gray.400" />
                  </InputLeftElement>
                  <Input
                    placeholder="Search students..."
                    value={searchInput}
                    onChange={e => setSearchInput(e.target.value)}
                  />
                  {(!isLoading && searchInput !== globalFilters.search) && <InputRightElement><Spinner size="sm" /></InputRightElement>}
                </InputGroup>
                {hasFilters && !isLoading && (
                  <Tooltip label="Clear all filters" hasArrow>
                    <IconButton
                      icon={<XMarkIcon className="h-5 w-5" />}
                      variant="ghost"
                      onClick={() => setColumnFilters(initialColumnFilters)}
                      aria-label="Clear all filters"
                    />
                  </Tooltip>
                )}
              </HStack>
            </Flex>

            <Text color={textColor} fontSize="sm" mb={4}>
              Showing {students.length} of {totalCount} students
            </Text>
          </Box>

          {/* Students Table */}
          <Box>
            {displayMode === 'desktop' ? (
              <Box overflowX="auto">
                <TableVirtuoso
                  data={students}
                  style={{ height: 'calc(100vh - 300px)' }}
                  components={{
                    Table: ({ style, ...props }) => <Table {...props} style={{ ...style }} />,
                    TableHead: Thead,
                    TableRow: ({ item: record, ...props }) => <Tr {...props} _hover={{ bg: hoverBg }} />,
                    TableBody: React.forwardRef(({ ...props }, ref) => <Tbody {...props} ref={ref} />),
                    EmptyPlaceholder: () => (
                      <Tr>
                        <Td colSpan={8} textAlign="center" py={8} borderColor={borderColor}>
                          No students found
                        </Td>
                      </Tr>
                    ),
                  }}
                  fixedHeaderContent={() => (
                    <Tr bg={gradientBg}>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Text color="white">Student ID</Text>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text color="white">Student Info</Text>
                          {renderFilterPopover('gender')}
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text color="white">Batch</Text>
                          {renderFilterPopover('batch')}
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Flex justify="space-between" align="center">
                          <Text color="white">RC Name</Text>
                          {renderFilterPopover('rcName')}
                        </Flex>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Text color="white">House</Text>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Text color="white">Home Town</Text>
                      </Th>
                      <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                        <Text color="white">Contact No</Text>
                      </Th>
                      <Th color="white" borderBottom="1px solid white">Actions</Th>
                    </Tr>
                  )}
                  itemContent={(index, student) => (
                    <>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor} fontFamily="mono">
                          {student.StudentCvueNo || 'N/A'}
                        </Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <VStack align="start" spacing={1}>
                          <Text fontWeight="medium" fontSize="sm" color={textColor}>{student.StudentName}</Text>
                          <HStack spacing={2}>
                            <Text fontSize="sm" color="teal.500">{student.Gender || 'N/A'}</Text>
                            <Text fontSize="sm" color={textColor}>-</Text>
                            <Text fontSize="sm" color={textColor}>{student.EmailID}</Text>
                          </HStack>
                          <Text fontSize="sm" color={textColor}>
                            {formatDate(student.DOB)}
                          </Text>
                        </VStack>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>
                          {student.Batch || 'N/A'}
                        </Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>
                          {student.RCName || 'N/A'}
                        </Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>
                          {student.House || 'N/A'}
                        </Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>
                          {student.HomeTown || 'N/A'}
                        </Text>
                      </Td>
                      <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                        <Text fontSize="sm" color={textColor}>
                          {student.ContactNo || 'N/A'}
                        </Text>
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
                          <Tooltip label="View details" hasArrow>
                            <IconButton
                              icon={<UserIcon className="h-4 w-4" />}
                              variant="ghost"
                              colorScheme="green"
                              size="sm"
                              onClick={() => handleModalOpen(student)}
                            />
                          </Tooltip>
                        </HStack>
                      </Td>
                    </>
                  )}
                />
              </Box>
            ) : (
              <Stack spacing={4} px={4} py={2}>
                {students.length === 0 ? (
                  <Text color={textColor}>No students found</Text>
                ) : (
                  students.map(student => (
                    <Card key={student.id} bg={bgColor} w="100%" p={4}>
                      <Stack direction="column" align="start" spacing={2}>
                        <Text fontSize="sm" color={textColor}>ID: {student.StudentCvueNo || 'N/A'}</Text>
                        <VStack align="start" spacing={1}>
                          <Text fontSize="sm" fontWeight="medium" color={textColor}>{student.StudentName}</Text>
                          <HStack spacing={2}>
                            <Text fontSize="sm" color="teal.500">{student.Gender || 'N/A'}</Text>
                            <Text fontSize="sm" color={textColor}>-</Text>
                            <Text fontSize="sm" color={textColor}>{student.EmailID || 'N/A'}</Text>
                          </HStack>
                          <Text fontSize="sm" color={textColor}>
                            {formatDate(student.DOB)}
                          </Text>
                        </VStack>
                        <Text fontSize="sm" color={textColor}>Batch: {student.Batch || 'N/A'}</Text>
                        <Text fontSize="sm" color={textColor}>RC Name: {student.RCName || 'N/A'}</Text>
                        <Text fontSize="sm" color={textColor}>House: {student.House || 'N/A'}</Text>
                        <Text fontSize="sm" color={textColor}>Home Town: {student.HomeTown || 'N/A'}</Text>
                        <Text fontSize="sm" color={textColor}>Contact: {student.ContactNo || 'N/A'}</Text>
                        <HStack spacing={2}>
                          <IconButton
                            icon={<PencilSquareIcon className="h-4 w-4" />}
                            variant="outline"
                            colorScheme="blue"
                            size="sm"
                            onClick={() => handleEditClick(student)}
                          />
                          <IconButton
                            icon={<UserIcon className="h-4 w-4" />}
                            variant="outline"
                            colorScheme="green"
                            size="sm"
                            onClick={() => handleModalOpen(student)}
                          />
                        </HStack>
                      </Stack>
                    </Card>
                  ))
                )}
              </Stack>
            )}
          </Box>
        </Card>

        {/* Edit Modal */}
        <Modal isOpen={isOpen} onClose={onClose}>
          <ModalOverlay />
          <ModalContent>
            <ModalHeader>Edit Student Information</ModalHeader>
            <ModalCloseButton />
            <ModalBody>
              {selectedStudent && (
                <VStack spacing={4}>
                  <Text fontWeight="bold">{selectedStudent.StudentName}</Text>

                  <FormControl>
                    <FormLabel>Home Town</FormLabel>
                    <Input
                      value={editForm.HomeTown}
                      onChange={e => setEditForm({ ...editForm, HomeTown: e.target.value })}
                      placeholder="Enter home town"
                    />
                  </FormControl>

                  <FormControl>
                    <FormLabel>Contact Number</FormLabel>
                    <Input
                      value={editForm.ContactNo}
                      onChange={e => setEditForm({ ...editForm, ContactNo: e.target.value })}
                      placeholder="Enter contact number"
                    />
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

        {/* Student Details Modal */}
        <Modal isOpen={isModalOpen} onClose={handleModalClose}>
          <ModalOverlay />
          <ModalContent maxWidth="500px">
            <ModalHeader bg={gradientBg} color="white" borderTopRadius="md">
              Student Details
            </ModalHeader>
            <ModalCloseButton color="white" />
            <ModalBody>
              {modalStudent && (
                <Flex direction={{ base: 'column', md: 'row' }} align="center">
                  <Box flexShrink={0} mb={{ base: 4, md: 0 }} mr={{ md: 4 }} mt={{ md: 2 }}>
                    {photoUrl && !photoError ? (
                      <Image
                        src={photoUrl}
                        alt="Student Photo"
                        boxSize="150px"
                        objectFit="cover"
                        borderRadius="md"
                        onError={() => setPhotoError(true)}
                      />
                    ) : (
                      <Box boxSize="150px" display="flex" alignItems="center" justifyContent="center" bg="gray.100" borderRadius="md">
                        <Icon as={UserIcon} w={16} h={16} color="gray.400" />
                      </Box>
                    )}
                    <IconButton
                      icon={<CameraIcon className="h-4 w-4" />}
                      onClick={triggerFileInput}
                      aria-label="Upload photo"
                      mt={2}
                    />
                    <Input
                      type="file"
                      accept=".jpg,.jpeg"
                      ref={fileInputRef}
                      onChange={handlePhotoUpload}
                      style={{ display: 'none' }}
                    />
                  </Box>
                  <VStack align="start" spacing={3}>
                    <Text fontWeight="bold" fontSize="lg" color="teal.500">{modalStudent.StudentName || 'N/A'}</Text>
                    <Text color={textColor}>Student ID: {modalStudent.StudentCvueNo || 'N/A'}</Text>
                    <Text color={textColor}>Email: {modalStudent.EmailID || 'N/A'}</Text>
                    <Text color={textColor}>Contact: {modalStudent.ContactNo || 'N/A'}</Text>
                    <Text color={textColor}>DOB: {formatDate(modalStudent.DOB)}</Text>
                    <Text color={textColor}>Batch: {modalStudent.Batch || 'N/A'}</Text>
                    <Text fontWeight="semibold" mt={4} color="gray.700">Father's Details</Text>
                    <Text color={textColor}>Name: {modalStudent.FatherName || 'N/A'}</Text>
                    <Text color={textColor}>Email: {modalStudent.FatherEmailID || 'N/A'}</Text>
                    <Text color={textColor}>Mobile: {modalStudent.FatherMobileNo || 'N/A'}</Text>
                    <Text fontWeight="semibold" mt={4} color="gray.700">Mother's Details</Text>
                    <Text color={textColor}>Name: {modalStudent.MotherName || 'N/A'}</Text>
                    <Text color={textColor}>Email: {modalStudent.MotherEmailID || 'N/A'}</Text>
                    <Text color={textColor}>Mobile: {modalStudent.MotherMobileNo || 'N/A'}</Text>
                  </VStack>
                </Flex>
              )}
            </ModalBody>
            <ModalFooter>
              <Button variant="outline" onClick={handleModalClose}>
                Close
              </Button>
            </ModalFooter>
          </ModalContent>
        </Modal>
      </Box>
      <ChatbotModal userId={user?.id} />
    </>
  );
}

export default StudentInfoTable;