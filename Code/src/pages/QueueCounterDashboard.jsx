import { useState, useEffect } from 'react';
import { io } from 'socket.io-client';
import {
  Box,
  Tabs,
  TabList,
  TabPanels,
  Tab,
  TabPanel,
  Table,
  Thead,
  Tbody,
  Tr,
  Th,
  Td,
  VStack,
  Flex,
  Text,
  Card,
  useToast,
  Input,
  InputGroup,
  InputLeftElement,
  Stack,
  Select,
  Spinner,
  HStack,
  ButtonGroup,
  Button,
  IconButton,
} from '@chakra-ui/react';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  MagnifyingGlassIcon,
} from '@heroicons/react/24/outline';
import { queueCountService } from '../services/QueueCountService';

function ReportDayDashboard() {
  const [locations, setLocations] = useState([]);
  const [queueCounts, setQueueCounts] = useState([]);
  const [summaryData, setSummaryData] = useState(null);
  const [selectedLocation, setSelectedLocation] = useState(null);
  const [queueList, setQueueList] = useState([]);
  const [totalCount, setTotalCount] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [filters, setFilters] = useState({ search: '', department: '' });
  const [isLoading, setIsLoading] = useState(true);

  const toast = useToast();
  const gradientBg = 'linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)';

  useEffect(() => {
    const fetchData = async () => {
      setIsLoading(true);
      try {
        const [locationsData, countsData, summaryData] = await Promise.all([
          queueCountService.getLocations(),
          queueCountService.getQueueCounts(),
          queueCountService.getSummaryTableData(),
        ]);
        setLocations(locationsData);
        setQueueCounts(countsData);
        setSummaryData(summaryData);
        setSelectedLocation(null);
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
  }, []);

  useEffect(() => {
    if (selectedLocation) {
      fetchQueueList();
    }
  }, [selectedLocation, currentPage, filters.department]);

  useEffect(() => {
    const socket = io('https://studenttracking.in:5173', {
      withCredentials: true,
      query: { token: localStorage.getItem('token') },
    });

    socket.on('queueCountsUpdated', (data) => {
      setQueueCounts(data);
    });

    socket.on('queueListUpdated', (data) => {
      if (
        selectedLocation &&
        data.locationName === selectedLocation.locationName &&
        data.DeviceId === selectedLocation.DeviceId
      ) {
        setQueueList(data.data.data);
        setTotalCount(data.data.total);
        setTotalPages(data.data.totalPages);
      }
    });

    return () => {
      socket.disconnect();
    };
  }, [selectedLocation]);

  const fetchQueueList = async () => {
    setIsLoading(true);
    try {
      const { locationName, DeviceId } = selectedLocation;
      const data = await queueCountService.getQueueList(locationName, DeviceId, filters.department, currentPage);
      if (data.message) {
        setQueueList([]);
        setTotalCount(0);
        setTotalPages(0);
        toast({
          title: data.message,
          status: 'info',
          duration: 3000,
        });
      } else {
        setQueueList(data.data);
        setTotalCount(data.total);
        setTotalPages(data.totalPages);
      }
    } catch (error) {
      toast({
        title: 'Error loading queue list',
        description: error.message,
        status: 'error',
        duration: 3000,
      });
    } finally {
      setIsLoading(false);
    }
  };

  const handleTabChange = (index) => {
    if (index === 0) {
      setSelectedLocation(null);
    } else {
      setSelectedLocation(locations[index - 1]);
      setCurrentPage(1);
    }
  };

  const goToPreviousPage = () => {
    if (currentPage > 1) setCurrentPage(currentPage - 1);
  };

  const goToNextPage = () => {
    if (currentPage < totalPages) setCurrentPage(currentPage + 1);
  };

  return (
    <Box p={8}>
      <Card variant="outline" bg="white" overflow="hidden">
        <Box px={6} py={4}>
          <Text fontSize="2xl" fontWeight="bold" color="gray.700">
            Report Day Dashboard
          </Text>
          <Text color="gray.600" fontSize="sm">
            Manage and view queue information by location
          </Text>
        </Box>

        <Tabs onChange={handleTabChange}>
          <TabList overflowX="auto" whiteSpace="nowrap">
            <Tab _selected={{ bg: gradientBg, color: 'white' }}>Summary</Tab>
            {locations.map((location, index) => (
              <Tab key={index} _selected={{ bg: gradientBg, color: 'white' }}>
                {location.locationName} - Device {location.DeviceId}
              </Tab>
            ))}
          </TabList>

          <TabPanels>
            {/* Summary Tab */}
            <TabPanel>
              {summaryData ? (
                summaryData.departments.length > 0 ? (
                  <VStack spacing={4}>
                    <Text fontSize="lg" fontWeight="bold">Overall Summary</Text>
                    <Box overflowX="auto">
                      <Table>
                        <Thead bg={gradientBg}>
                          <Tr>
                            <Th color="white">Department</Th>
                            {summaryData.locations.map(loc => (
                              <Th key={loc} color="white">{loc}</Th>
                            ))}
                            <Th color="white">Total</Th>
                          </Tr>
                        </Thead>
                        <Tbody>
                          {summaryData.departments.map(dept => (
                            <Tr key={dept}>
                              <Td>{dept}</Td>
                              {summaryData.locations.map(loc => (
                                <Td key={loc}>{summaryData.data[dept][loc]}</Td>
                              ))}
                              <Td><strong>{summaryData.data[dept].total}</strong></Td>
                            </Tr>
                          ))}
                          <Tr>
                            <Td><strong>Total</strong></Td>
                            {summaryData.locations.map(loc => (
                              <Td key={loc}><strong>{summaryData.totals[loc]}</strong></Td>
                            ))}
                            <Td><strong>{summaryData.totals.grandTotal}</strong></Td>
                          </Tr>
                        </Tbody>
                      </Table>
                    </Box>
                  </VStack>
                ) : (
                  <Text>No data available</Text>
                )
              ) : (
                <Text>Loading summary data...</Text>
              )}
            </TabPanel>

            {/* Location Tabs */}
            {locations.map((location, index) => (
              <TabPanel key={index}>
                <VStack spacing={4}>
                  <Text fontSize="lg" fontWeight="bold">{location.locationName} - Device {location.DeviceId}</Text>
                  {/* Department Summary Table */}
                  <Box w="50%">
                    <Table>
                      <Thead bg={gradientBg}>
                        <Tr>
                          <Th color="white">Department</Th>
                          <Th color="white">Count</Th>
                        </Tr>
                      </Thead>
                      <Tbody>
                        {queueCounts.find(loc => loc.locationName === location.locationName && loc.DeviceId === location.DeviceId)?.departments &&
                          Object.entries(queueCounts.find(loc => loc.locationName === location.locationName && loc.DeviceId === location.DeviceId).departments).map(([dept, count], deptIndex) => (
                            <Tr key={deptIndex}>
                              <Td>{dept}</Td>
                              <Td>{count}</Td>
                            </Tr>
                          ))}
                      </Tbody>
                    </Table>
                  </Box>

                  {/* Filters */}
                  <Stack direction={{ base: 'column', md: 'row' }} spacing={4} mb={6}>
                    <InputGroup maxW={{ md: '300px' }}>
                      <InputLeftElement pointerEvents="none">
                        <MagnifyingGlassIcon className="h-5 w-5 text-gray-400" />
                      </InputLeftElement>
                      <Input
                        placeholder="Search employees..."
                        value={filters.search}
                        onChange={e => setFilters({ ...filters, search: e.target.value })}
                      />
                    </InputGroup>

                    <Select
                      placeholder="Filter by Department"
                      value={filters.department}
                      onChange={e => setFilters({ ...filters, department: e.target.value })}
                      maxW={{ md: '200px' }}
                    >
                      {queueCounts.find(loc => loc.locationName === location.locationName && loc.DeviceId === location.DeviceId)?.departments &&
                        Object.keys(queueCounts.find(loc => loc.locationName === location.locationName && loc.DeviceId === location.DeviceId).departments).map(dept => (
                          <option key={dept} value={dept}>{dept}</option>
                        ))}
                    </Select>
                  </Stack>

                  {/* Queue List Table */}
                  <Box w="full" overflowX="auto">
                    <Table>
                      <Thead bg={gradientBg}>
                        <Tr>
                          <Th color="white">Employee ID</Th>
                          <Th color="white">Employee Name</Th>
                          <Th color="white">Gender</Th>
                          <Th color="white">Department</Th>
                        </Tr>
                      </Thead>
                      <Tbody>
                        {isLoading ? (
                          <Tr>
                            <Td colSpan={4} textAlign="center" py={8}>
                              <Spinner size="sm" mr={2} /> Loading...
                            </Td>
                          </Tr>
                        ) : queueList.length === 0 ? (
                          <Tr>
                            <Td colSpan={4} textAlign="center" py={8}>
                              No employees found
                            </Td>
                          </Tr>
                        ) : (
                          queueList.map((employee, empIndex) => (
                            <Tr key={empIndex}>
                              <Td>{employee.EmployeeId}</Td>
                              <Td>{employee.EmployeeName}</Td>
                              <Td>{employee.Gender}</Td>
                              <Td>{employee.Department}</Td>
                            </Tr>
                          ))
                        )}
                      </Tbody>
                    </Table>
                  </Box>

                  {/* Pagination */}
                  <Flex justify="space-between" align="center" mt={4}>
                    <Text color="gray.600" fontSize="sm">
                      Showing {queueList.length} of {totalCount} employees
                    </Text>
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
                </VStack>
              </TabPanel>
            ))}
          </TabPanels>
        </Tabs>
      </Card>
    </Box>
  );
}

export default ReportDayDashboard;
