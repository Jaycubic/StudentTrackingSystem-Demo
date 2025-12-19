import { useState, useEffect } from 'react';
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
  useBreakpointValue,
  ButtonGroup,
  Button,
} from '@chakra-ui/react';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  MagnifyingGlassIcon,
} from '@heroicons/react/24/outline';
import TrackingInfoService from '../services/TrackingInfoService';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';
dayjs.extend(utc);
dayjs.extend(timezone);
import ChatbotModal from '../components/ChatbotModal';

const PAGE_LIMIT = 20;

function fmtDateShort(d) {
  if (!d) return 'N/A';
  // d may be:
  //  - an IST-formatted string like "2025-09-14 00:01:00" (no timezone) -- stored by server
  //  - an ISO string like "2025-09-14T00:01:00.000Z" (UTC)
  // Handle both: parse then display in Asia/Kolkata
  try {
    const s = String(d);
    // If looks like ISO (has 'T' or ends with 'Z'), parse normally then convert to IST
    if (s.includes('T') || s.endsWith('Z')) {
      return dayjs(s).tz('Asia/Kolkata').format('YYYY-MM-DD HH:mm:ss');
    }
    // Otherwise assume it's already an IST-like string; parse as Asia/Kolkata and format
    return dayjs.tz(s, 'Asia/Kolkata').format('YYYY-MM-DD HH:mm:ss');
  } catch (e) {
    // fallback to original simple formatting (keeps UI robust)
    return String(d).replace('T', ' ').slice(0, 19);
  }
}

function TrackingInfo() {
  const user = JSON.parse(localStorage.getItem('user'));
  const [students, setStudents] = useState([]);
  const [totalCount, setTotalCount] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [filters, setFilters] = useState({ search: '', inout: '', fromDate: '', toDate: '' });
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);

  const toast = useToast();
  const displayMode = useBreakpointValue({ base: 'mobile', md: 'desktop' });

  const bgColor = useColorModeValue('white', 'gray.800');
  const textColor = useColorModeValue('gray.600', 'gray.300');
  const borderColor = useColorModeValue('gray.200', 'gray.600');
  const gradientBg = 'linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)';

  // NEW: IN/OUT coloring logic — OUT => red, IN => green, no punch/other => blue
  const getInOutBgColor = (inout) => {
    if (inout === 'OUT') return 'red.100';
    if (inout === 'IN') return 'green.100';
    return 'blue.100';
  };

  // NEW: NoOfDays coloring logic — 0 or 1 => green, 2 => orange, >=3 => red
  const getDaysBgColor = (noOfDays) => {
    if (noOfDays == null || noOfDays === '') return 'inherit';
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
        const [studentsDataData, total] = await Promise.all([
          TrackingInfoService.getTrackingDetails(currentPage, filters),
          TrackingInfoService.getTotalCount(filters),
        ]);
        setStudents(studentsDataData);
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
                  Tracking Info
                </Text>
                <Text color={textColor} fontSize="sm">
                  Manage student tracking records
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
                placeholder="Filter by IN/OUT"
                value={filters.inout}
                onChange={e => setFilters({ ...filters, inout: e.target.value })}
                maxW={{ md: '200px' }}
              >
                <option value="IN">IN</option>
                <option value="OUT">OUT</option>
              </Select>

              {/* Label placed directly above the date input (the actual filter) */}
              <Box maxW={{ md: '200px' }}>
                <Text color={textColor} fontSize="xs" mb={1} opacity={0.7}>
                  Filter applies to Last punch date
                </Text>
                <Input
                  type="date"
                  placeholder="Filter by Last punch date"
                  value={filters.fromDate}
                  onChange={e => setFilters({ ...filters, fromDate: e.target.value, toDate: e.target.value })}
                  maxW="100%"
                />
              </Box>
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
                      <Th color="white" borderColor="white" textAlign="center">IN/OUT</Th>
                      <Th color="white" borderColor="white" textAlign="center">No of Days</Th>
                      <Th color="white" borderColor="white">Device Name</Th>
                      <Th color="white" borderColor="white">Last Punch Date</Th>
                      <Th color="white" borderColor="white" textAlign="center">Device ID</Th>
                    </Tr>
                  </Thead>
                  <Tbody>
                    {isLoading ? (
                      <Tr>
                        <Td colSpan={7} textAlign="center" py={8} borderColor={borderColor}>
                          <Spinner size="sm" mr={2} /> Loading...
                        </Td>
                      </Tr>
                    ) : students.length === 0 ? (
                      <Tr>
                        <Td colSpan={7} textAlign="center" py={8} borderColor={borderColor}>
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
                          {/* IN/OUT column now uses updated coloring (red/green/blue) */}
                          <Td
                            borderColor={borderColor}
                            bg={getInOutBgColor(student.INOUT)}
                            textAlign="center"
                          >
                            <Text fontSize="sm" color={textColor}>{student.INOUT || 'N/A'}</Text>
                          </Td>
                          {/* No of Days column now uses new days coloring */}
                          <Td
                            borderColor={borderColor}
                            textAlign="center"
                            bg={getDaysBgColor(student.NoOfDays)}
                          >
                            <Text fontSize="sm" color={textColor}>{student.NoOfDays != null ? student.NoOfDays : 'N/A'}</Text>
                          </Td>
                          <Td borderColor={borderColor}>
                            <Text fontSize="sm" color={textColor}>{student.DeviceName || 'N/A'}</Text>
                          </Td>
                          <Td borderColor={borderColor}>
                            <Text fontSize="sm" color={textColor}>{fmtDateShort(student.LastPunchDate) || 'N/A'}</Text>
                          </Td>
                          <Td borderColor={borderColor} textAlign="center">
                            <Text fontSize="sm" color={textColor}>{student.DeviceId || 'N/A'}</Text>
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
                        <Box bg={getInOutBgColor(student.INOUT)} p={1} borderRadius="md">
                          <Text fontSize="sm" color={textColor}>IN/OUT: {student.INOUT || 'N/A'}</Text>
                        </Box>
                        {/* Mobile: show Days with same background color as table */}
                        <Box w="100%" bg={getDaysBgColor(student.NoOfDays)} borderRadius="md" p={1}>
                          <Text fontSize="sm" textAlign="center" color={textColor}>Days: {student.NoOfDays != null ? student.NoOfDays : 'N/A'}</Text>
                        </Box>
                        <Text fontSize="sm">Device: {student.DeviceName || 'N/A'}</Text>
                        <Text fontSize="sm">Last Punch: {fmtDateShort(student.LastPunchDate) || 'N/A'}</Text>
                        <Text fontSize="sm">Device ID: {student.DeviceId || 'N/A'}</Text>
                      </VStack>
                    </Card>
                  ))
                )}
              </VStack>
            )}
          </Box>
        </Card>
      </Box>
      <ChatbotModal userId={user?.id} />
    </>
  );
}

export default TrackingInfo;
