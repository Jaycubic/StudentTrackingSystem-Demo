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
  InputRightElement,
  Stack,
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
  Select,
  Popover,
  PopoverTrigger,
  PopoverContent,
  PopoverArrow,
  PopoverBody,
  Portal,
  Checkbox,
} from '@chakra-ui/react';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  PencilSquareIcon,
  MagnifyingGlassIcon,
  FunnelIcon,
  XMarkIcon,
} from '@heroicons/react/24/outline';
import { TableVirtuoso } from 'react-virtuoso';
import ParentInfoService from '../services/ParentInfoService';

function ParentInfo() {
  const [students, setStudents] = useState([]);
  const [totalCount, setTotalCount] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedStudent, setSelectedStudent] = useState(null);
  const [editForm, setEditForm] = useState({
    id: '',
    FatherName: '',
    FatherEmailID: '',
    FatherMobileNo: '',
    MotherName: '',
    MotherEmailID: '',
    MotherMobileNo: ''
  });
  const [globalFilters, setGlobalFilters] = useState({ search: '' });
  const initialColumnFilters = { rcName: [] };
  const [columnFilters, setColumnFilters] = useState(initialColumnFilters);
  const [sortField, setSortField] = useState('');
  const [sortDir, setSortDir] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [searchInput, setSearchInput] = useState('');
  const [loadingFilters, setLoadingFilters] = useState({});
  const toast = useToast();
  const { isOpen, onOpen, onClose } = useDisclosure();
  const cancelRef = useRef();
  const displayMode = useBreakpointValue({ base: 'mobile', md: 'desktop' });
  const bgColor = useColorModeValue('white', 'gray.800');
  const textColor = useColorModeValue('gray.600', 'gray.300');
  const borderColor = useColorModeValue('gray.200', 'gray.600');
  const gradientBg = 'linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)';
  const titleColor = useColorModeValue('gray.700', 'white');
  const hoverBg = useColorModeValue('gray.50', 'gray.700');

  const hasFilters = columnFilters.rcName.length > 0;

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
          ParentInfoService.getParentDetails(currentPage, backendFilters, sortField, sortDir),
          ParentInfoService.getTotalCount(backendFilters),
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
        setLoadingFilters({});
      }
    };
    fetchData();
  }, [currentPage, globalFilters, columnFilters, sortField, sortDir]);

  const handleEditClick = (student) => {
    setSelectedStudent(student);
    setEditForm({
      id: student.id,
      FatherName: student.FatherName || '',
      FatherEmailID: student.FatherEmailID || '',
      FatherMobileNo: student.FatherMobileNo || '',
      MotherName: student.MotherName || '',
      MotherEmailID: student.MotherEmailID || '',
      MotherMobileNo: student.MotherMobileNo || ''
    });
    onOpen();
  };

  const handleSubmit = async () => {
    try {
      await ParentInfoService.updateStudent(selectedStudent.id, editForm);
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
          const vals = await ParentInfoService.getUnique(column, filterText);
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

  return (
    <Box p={8}>
      <Card variant="outline" bg={bgColor} overflow="hidden">
        <Box px={6} py={4}>
          {/* Header */}
          <Flex justify="space-between" align="center" mb={4}>
            <Box>
              <Text fontSize="2xl" fontWeight="bold" color={titleColor}>
                Parent Info
              </Text>
              <Text color={textColor} fontSize="sm">
                Manage student parent records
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
                      <Td colSpan={6} textAlign="center" py={8} borderColor={borderColor}>
                        {isLoading ? (
                          <>
                            <Spinner size="sm" mr={2} /> Loading...
                          </>
                        ) : (
                          'No students found'
                        )}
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
                      <Text color="white">Student Info</Text>
                    </Th>
                    <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                      <Text color="white">Father Info</Text>
                    </Th>
                    <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                      <Text color="white">Mother Info</Text>
                    </Th>
                    <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                      <Flex justify="space-between" align="center">
                        <Text color="white">RC Name</Text>
                        {renderFilterPopover('rcName')}
                      </Flex>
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
                        <Text fontSize="sm" color={textColor}>{student.EmailID}</Text>
                      </VStack>
                    </Td>
                    <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                      <VStack align="start" spacing={1}>
                        <Text fontWeight="medium" fontSize="sm" color={textColor}>{student.FatherName || 'N/A'}</Text>
                        <Text fontSize="sm" color={textColor}>{student.FatherEmailID || 'N/A'}</Text>
                        <Text fontSize="sm" color={textColor}>{student.FatherMobileNo || 'N/A'}</Text>
                      </VStack>
                    </Td>
                    <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                      <VStack align="start" spacing={1}>
                        <Text fontWeight="medium" fontSize="sm" color={textColor}>{student.MotherName || 'N/A'}</Text>
                        <Text fontSize="sm" color={textColor}>{student.MotherEmailID || 'N/A'}</Text>
                        <Text fontSize="sm" color={textColor}>{student.MotherMobileNo || 'N/A'}</Text>
                      </VStack>
                    </Td>
                    <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                      <Text fontSize="sm" color={textColor}>
                        {student.RCName || 'N/A'}
                      </Text>
                    </Td>
                    <Td borderColor={borderColor}>
                      <Tooltip label="Edit student" hasArrow>
                        <IconButton
                          icon={<PencilSquareIcon className="h-4 w-4" />}
                          variant="ghost"
                          colorScheme="blue"
                          size="sm"
                          onClick={() => handleEditClick(student)}
                        />
                      </Tooltip>
                    </Td>
                  </>
                )}
              />
            </Box>
          ) : (
            <Stack spacing={4} px={4} py={2}>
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
                      <Text fontSize="sm" color={textColor}>ID: {student.StudentCvueNo || 'N/A'}</Text>
                      <VStack align="start" spacing={1}>
                        <Text fontSize="sm" fontWeight="medium" color={textColor}>{student.StudentName || 'N/A'}</Text>
                        <Text fontSize="sm" color={textColor}>{student.EmailID || 'N/A'}</Text>
                      </VStack>
                      <Text fontSize="sm" color={textColor}>Father Name: {student.FatherName || 'N/A'}</Text>
                      <Text fontSize="sm" color={textColor}>Father Email: {student.FatherEmailID || 'N/A'}</Text>
                      <Text fontSize="sm" color={textColor}>Father Mobile: {student.FatherMobileNo || 'N/A'}</Text>
                      <Text fontSize="sm" color={textColor}>Mother Name: {student.MotherName || 'N/A'}</Text>
                      <Text fontSize="sm" color={textColor}>Mother Email: {student.MotherEmailID || 'N/A'}</Text>
                      <Text fontSize="sm" color={textColor}>Mother Mobile: {student.MotherMobileNo || 'N/A'}</Text>
                      <Text fontSize="sm" color={textColor}>RC Name: {student.RCName || 'N/A'}</Text>
                      <IconButton
                        icon={<PencilSquareIcon className="h-4 w-4" />}
                        variant="outline"
                        colorScheme="blue"
                        size="sm"
                        onClick={() => handleEditClick(student)}
                      />
                    </VStack>
                  </Card>
                ))
              )}
            </Stack>
          )}
        </Box>
      </Card>
      <Modal isOpen={isOpen} onClose={onClose}>
        <ModalOverlay />
        <ModalContent>
          <ModalHeader>Edit Parent Information</ModalHeader>
          <ModalCloseButton />
          <ModalBody>
            {selectedStudent && (
              <VStack spacing={4}>
                <Text fontWeight="bold">{selectedStudent.StudentName} ({selectedStudent.EmailID})</Text>
                <FormControl>
                  <FormLabel>Father Name</FormLabel>
                  <Input
                    value={editForm.FatherName}
                    onChange={e => setEditForm({ ...editForm, FatherName: e.target.value })}
                    placeholder="Enter Father Name"
                  />
                </FormControl>
                <FormControl>
                  <FormLabel>Father Email</FormLabel>
                  <Input
                    value={editForm.FatherEmailID}
                    onChange={e => setEditForm({ ...editForm, FatherEmailID: e.target.value })}
                    placeholder="Enter Father Email"
                  />
                </FormControl>
                <FormControl>
                  <FormLabel>Father Mobile</FormLabel>
                  <Input
                    value={editForm.FatherMobileNo}
                    onChange={e => setEditForm({ ...editForm, FatherMobileNo: e.target.value })}
                    placeholder="Enter Father Mobile"
                  />
                </FormControl>
                <FormControl>
                  <FormLabel>Mother Name</FormLabel>
                  <Input
                    value={editForm.MotherName}
                    onChange={e => setEditForm({ ...editForm, MotherName: e.target.value })}
                    placeholder="Enter Mother Name"
                  />
                </FormControl>
                <FormControl>
                  <FormLabel>Mother Email</FormLabel>
                  <Input
                    value={editForm.MotherEmailID}
                    onChange={e => setEditForm({ ...editForm, MotherEmailID: e.target.value })}
                    placeholder="Enter Mother Email"
                  />
                </FormControl>
                <FormControl>
                  <FormLabel>Mother Mobile</FormLabel>
                  <Input
                    value={editForm.MotherMobileNo}
                    onChange={e => setEditForm({ ...editForm, MotherMobileNo: e.target.value })}
                    placeholder="Enter Mother Mobile"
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
    </Box>
  );
}

export default ParentInfo;