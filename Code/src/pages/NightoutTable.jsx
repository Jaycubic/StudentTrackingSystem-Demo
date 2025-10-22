// Install: npm install react-virtuoso
// components/NightoutTable.jsx
import React, { useEffect, useState, useRef } from 'react';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';
dayjs.extend(utc);
dayjs.extend(timezone);

import {
  Box, Table, Thead, Tbody, Tr, Th, Td, Checkbox, Button, ButtonGroup, Input, HStack,
  Modal, ModalOverlay, ModalContent, ModalHeader, ModalBody, ModalFooter, Spinner, Text, useToast,
  VStack, Badge, Flex, Tooltip, IconButton, Card, useColorModeValue, Switch,
  Popover, PopoverTrigger, PopoverContent, PopoverArrow, PopoverBody, Portal,
  CheckboxGroup, useBreakpointValue, InputGroup, InputLeftElement, InputRightElement
} from '@chakra-ui/react';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  EnvelopeIcon,
  ArrowDownTrayIcon,
  FunnelIcon,
  XMarkIcon,
  ChevronUpDownIcon,
  MagnifyingGlassIcon
} from '@heroicons/react/24/outline';
import { TableVirtuoso } from 'react-virtuoso';
import { nightoutService } from '../services/nightoutService';
import { autoSwitchService } from '../services/autoSwitchService';
import { io } from 'socket.io-client';

const API_WS = process.env.REACT_APP_WS_BASE || 'https://studenttracking.in:5173';
const PAGE_LIMIT = 100; // Increased for virtualization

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

export default function NightoutTable() {
  const [rows, setRows] = useState([]);
  const [totalPages, setTotalPages] = useState(1);
  const [selected, setSelected] = useState([]);
  const [searchInput, setSearchInput] = useState('');
  const [globalFilters, setGlobalFilters] = useState({ search: '' });
  const initialColumnFilters = {
    batch: [],
    rcName: [],
    emailStatus: [],
  };
  const [columnFilters, setColumnFilters] = useState(initialColumnFilters);
  const [sortField, setSortField] = useState('');
  const [sortDir, setSortDir] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [uniqueValues, setUniqueValues] = useState({
    batch: [],
    rcName: [],
    emailStatus: ['success', 'failed', 'notsent'], // Hardcoded for emailStatus
  });
  const [filterTexts, setFilterTexts] = useState({});
  const [loading, setLoading] = useState(true);
  const [loadingFilters, setLoadingFilters] = useState({});
  const [sending, setSending] = useState(false);
  const [progress, setProgress] = useState({ sent: 0, total: 0, results: [] });
  const [switchStatus, setSwitchStatus] = useState(false);
  const toast = useToast();
  const socketRef = useRef(null);

  // UI colors and card background like your screenshot
  const cardBg = useColorModeValue('white', 'gray.800');
  const gradientBg = 'linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)';
  const textColor = useColorModeValue('gray.600', 'gray.300');
  const borderColor = useColorModeValue('gray.200', 'gray.600');
  const titleColor = useColorModeValue('gray.700', 'white');
  const hoverBg = useColorModeValue('gray.50', 'gray.700');

  const filterableColumns = ['batch', 'rcName', 'emailStatus'];

  const hasFilters = Object.values(columnFilters).some(arr => arr.length > 0);

  // Debounce search input
  useEffect(() => {
    const timer = setTimeout(() => {
      setGlobalFilters(prev => ({ ...prev, search: searchInput }));
    }, 500);
    return () => clearTimeout(timer);
  }, [searchInput]);

  // Reset page to 1 when filters or sort change
  useEffect(() => {
    setCurrentPage(1);
  }, [globalFilters, columnFilters, sortField, sortDir]);

  // Fetch unique values for filterable columns
  useEffect(() => {
    const fetchUniques = async () => {
      const uniques = { ...uniqueValues };
      for (const col of filterableColumns) {
        if (col === 'emailStatus') continue; // Hardcoded
        try {
          // Assume nightoutService has getUnique(col) - add if needed
          uniques[col] = await nightoutService.getUnique(col);
        } catch (error) {
          console.error(`Error fetching unique for ${col}:`, error);
          uniques[col] = [];
        }
      }
      setUniqueValues(uniques);
    };
    fetchUniques();
  }, []);

  // Fetch data
  useEffect(() => {
    const fetchPage = async () => {
      setLoading(true);
      try {
        const filters = { ...globalFilters };
        for (const col in columnFilters) {
          if (columnFilters[col].length > 0) {
            filters[col] = columnFilters[col].join(',');
          }
        }
        const resp = await nightoutService.getLogs(currentPage, PAGE_LIMIT, filters.search || '', filters);
        setRows(resp.data || []);
        setTotalPages(resp.totalPages || 1);
      } catch (err) {
        toast({ title: 'Error loading logs', description: (err?.message || JSON.stringify(err)), status: 'error', duration: 4000 });
      } finally {
        setLoading(false);
      }
    };

    fetchPage();
  }, [currentPage, globalFilters, columnFilters, sortField, sortDir]);

  // Fetch switch status on mount
  useEffect(() => {
    autoSwitchService.getSwitch().then(data => setSwitchStatus(data.status || false)).catch(err => console.error(err));
  }, []);

  useEffect(() => {
    // socket setup for progress events
    socketRef.current = io(API_WS, { transports: ['websocket'], withCredentials: true });

    socketRef.current.on('connect', () => {
      if (process.env.NODE_ENV !== 'production') console.log('Socket connected', socketRef.current.id);
    });

    socketRef.current.on('nightoutEmailProgress', (payload) => {
      setProgress(prev => {
        const newSent = prev.sent + 1;
        const results = [...prev.results, payload];
        return { ...prev, sent: newSent, results };
      });
    });

    socketRef.current.on('nightoutEmailBatchStart', (p) => {
      setProgress({ sent: 0, total: p.total, results: [] });
    });

    socketRef.current.on('nightoutEmailBatchFinished', (p) => {
      toast({ title: 'Email batch finished', status: 'success', duration: 2000 });
      setSending(false);
    });

    socketRef.current.on('autoNightoutSwitchToggled', (payload) => {
      setSwitchStatus(payload.status);
    });

    socketRef.current.on('disconnect', (reason) => {
      if (process.env.NODE_ENV !== 'production') console.warn('Socket disconnected:', reason);
    });

    return () => {
      try { socketRef.current.disconnect(); } catch (e) {}
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function toggleSelect(id) {
    setSelected(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
  }

  function handleSelectAll() {
    if (selected.length === rows.length) setSelected([]);
    else setSelected(rows.map(r => r.id));
  }

  async function handleSendEmails() {
    if (!selected || selected.length === 0) {
      toast({ title: 'No selection', description: 'Select at least one row', status: 'warning' });
      return;
    }

    try {
      setSending(true);
      setProgress({ sent: 0, total: selected.length, results: [] });
      await nightoutService.sendEmails(selected);
      toast({ title: 'Queued', description: `Queued ${selected.length} emails for sending`, status: 'info' });
      // worker will update progress via sockets
    } catch (err) {
      toast({ title: 'Failed to enqueue', description: (err?.message || JSON.stringify(err)), status: 'error' });
      setSending(false);
    }
  }

  async function handleDownloadEmailLogs() {
    try {
      await nightoutService.downloadEmailLogs();
      toast({ title: 'Excel downloaded', status: 'success', duration: 2000 });
    } catch (err) {
      toast({ title: 'No email logs', description: err.message || 'No email logs detail available for existing Students in the Nightoutlogs', status: 'info', duration: 4000 });
    }
  }

  function handleToggleSwitch() {
    const newStatus = !switchStatus;
    autoSwitchService.toggleSwitch(newStatus).then(() => {
      setSwitchStatus(newStatus);
      if (newStatus) {
        toast({
          title: 'Email Assistant Enabled',
          description: 'Automatic emails will be sent to flagged nightout students at 12:15 AM IST every midnight. Reports will be emailed to admin.',
          status: 'success',
          duration: 5000,
          isClosable: true,
        });
      }
    }).catch(err => {
      toast({ title: 'Failed to toggle', description: err.message, status: 'error' });
    });
  }

  // Pagination handlers
  const goToPreviousPage = () => {
    if (currentPage > 1) setCurrentPage(currentPage - 1);
  };

  const goToNextPage = () => {
    if (currentPage < totalPages) setCurrentPage(currentPage + 1);
  };

  // Handle individual checkbox change
  const handleCheckboxChange = (column, val, isChecked) => {
    setLoadingFilters(prev => ({
      ...prev,
      [column]: {
        ...prev[column],
        [val || 'blank']: true,
      }
    }));

    setColumnFilters(prev => {
      const current = [...(prev[column] || [])];
      if (isChecked) {
        if (!current.includes(val)) {
          current.push(val);
        }
      } else {
        const index = current.indexOf(val);
        if (index > -1) {
          current.splice(index, 1);
        }
      }
      return { ...prev, [column]: current };
    });
  };

  // Handle sort
  const handleSort = (column, dir) => {
    setSortField(column);
    setSortDir(dir);
  };

  // Filter Popover Content Component
  const FilterPopoverContent = ({ column }) => {
    const [filterText, setFilterText] = useState('');
    const [filteredValues, setFilteredValues] = useState([]);
    const [blanksMatch, setBlanksMatch] = useState(true);

    useEffect(() => {
      const lcFilter = filterText.toLowerCase();
      setBlanksMatch(filterText === '' || '(blank)'.toLowerCase().includes(lcFilter));

      const timer = setTimeout(() => {
        const vals = uniqueValues[column] || [];
        const sorted = vals
          .filter(val => (val || '').toLowerCase().includes(lcFilter))
          .sort((a, b) => {
            const aStr = a || '';
            const bStr = b || '';
            const aLc = aStr.toLowerCase();
            const bLc = bStr.toLowerCase();
            const aStarts = aLc.startsWith(lcFilter);
            const bStarts = bLc.startsWith(lcFilter);
            if (aStarts !== bStarts) return aStarts ? -1 : 1;
            return aStr.localeCompare(bStr);
          });
        setFilteredValues(sorted);
      }, 300);

      return () => clearTimeout(timer);
    }, [filterText, column]);

    const handleSelectAll = () => {
      const loadObj = {};
      filteredValues.forEach(item => {
        loadObj[String(item)] = true;
      });
      if (blanksMatch) loadObj['blank'] = true;
      setLoadingFilters(prev => ({
        ...prev,
        [column]: loadObj,
      }));

      const fullFiltered = [...filteredValues];
      if (blanksMatch) fullFiltered.push('');
      setColumnFilters(prev => ({ ...prev, [column]: fullFiltered }));
    };

    const handleClear = () => {
      const current = columnFilters[column] || [];
      const loadObj = {};
      current.forEach(val => {
        loadObj[val || 'blank'] = true;
      });
      setLoadingFilters(prev => ({
        ...prev,
        [column]: loadObj,
      }));
      setColumnFilters(prev => ({ ...prev, [column]: [] }));
    };

    const data = [...(blanksMatch ? [''] : []), ...filteredValues];

    return (
      <VStack align="stretch" spacing={2}>
        <Button size="sm" onClick={() => handleSort(column, 'asc')}>Sort A to Z</Button>
        <Button size="sm" onClick={() => handleSort(column, 'desc')}>Sort Z to A</Button>
        <Text fontSize="sm" fontWeight="bold">Filter by values</Text>
        <Input 
          placeholder="Search" 
          size="sm" 
          value={filterText}
          onChange={e => setFilterText(e.target.value)}
        />
        <Flex justify="space-between" align="center">
          <Button variant="link" size="sm" onClick={handleSelectAll}>Select all</Button>
          <Button variant="link" size="sm" onClick={handleClear}>Clear</Button>
          <Text fontSize="sm">{data.length}</Text>
        </Flex>
        <TableVirtuoso
          style={{ height: '150px', width: '100%' }}
          data={data}
          components={{
            Table: ({ style, ...props }) => <Table {...props} style={{ ...style }} />,
            TableBody: React.forwardRef(({ ...props }, ref) => <Tbody {...props} ref={ref} />),
          }}
          itemContent={(index, val) => {
            const key = val || 'blank';
            return (
              <Tr key={key}>
                <Td>
                  <Flex align="center" w="full">
                    <Checkbox 
                      value={val}
                      isChecked={columnFilters[column]?.includes(val)}
                      onChange={e => handleCheckboxChange(column, val, e.target.checked)}
                    >
                      {val || '(Blank)'}
                    </Checkbox>
                    {loadingFilters[column]?.[val || 'blank'] && <Spinner size="xs" ml="auto" />}
                  </Flex>
                </Td>
              </Tr>
            );
          }}
        />
      </VStack>
    );
  };

  // Render filter popover
  const renderFilterPopover = (column) => {
    return (
      <Popover placement="bottom-end">
        <PopoverTrigger>
          <IconButton
            icon={<FunnelIcon className="h-4 w-4" />}
            variant="ghost"
            size="sm"
            aria-label={`Filter ${column}`}
          />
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
  };

  // Render sort icon
  const renderSortIcon = (column) => {
    if (sortField !== column) return <ChevronUpDownIcon className="h-4 w-4" />;
    return sortDir === 'asc' ? <ChevronUpDownIcon className="h-4 w-4 rotate-180" /> : <ChevronUpDownIcon className="h-4 w-4" />;
  };

  return (
    <Box p={8}>
      <Card bg={cardBg} boxShadow="sm" borderRadius="lg" overflow="hidden">
        <Box px={6} py={4}>
          <Flex justify="space-between" align="center" mb={4}>
            <Box>
              <Text fontSize="2xl" fontWeight="bold" color={titleColor}>Night-out Logs</Text>
              <Text color={textColor} fontSize="sm">Flagged students whose return date is past and are currently OUT / NO PUNCH</Text>
            </Box>
            <HStack spacing={3}>
              <VStack align="center" spacing={1}>
                <Tooltip label="Email Assistant" placement="top">
                  <IconButton
                    icon={<EnvelopeIcon className="h-5 w-5" />}
                    variant="ghost"
                    aria-label="Email Assistant"
                  />
                </Tooltip>
                <Switch isChecked={switchStatus} onChange={handleToggleSwitch} />
              </VStack>
              <Tooltip label="Send selected emails to parents/students" placement="top">
                <IconButton
                  colorScheme="green"
                  aria-label="Send Emails"
                  icon={<EnvelopeIcon className="h-5 w-5" />}
                  onClick={handleSendEmails}
                  isDisabled={selected.length === 0 || sending}
                  isLoading={sending}
                />
              </Tooltip>
              <Tooltip label="Download email logs as Excel" placement="top">
                <IconButton
                  colorScheme="blue"
                  aria-label="Download Email Logs"
                  icon={<ArrowDownTrayIcon className="h-5 w-5" />}
                  onClick={handleDownloadEmailLogs}
                />
              </Tooltip>
            </HStack>
          </Flex>

          {/* Search, Clear, and Pagination in one row */}
          <Flex justify="space-between" align="center" mb={4}>
            <HStack spacing={2}>
              <InputGroup maxW="420px">
                <InputLeftElement pointerEvents="none">
                  <MagnifyingGlassIcon className="h-5 w-5 text-gray.400" />
                </InputLeftElement>
                <Input
                  placeholder="Search by name / cvue / batch / email"
                  value={searchInput}
                  onChange={e => setSearchInput(e.target.value)}
                />
                {(loading || searchInput !== globalFilters.search) && <InputRightElement><Spinner size="sm" /></InputRightElement>}
              </InputGroup>
              {hasFilters && (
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

          <Text color={textColor} fontSize="sm" mb={4}>
            Showing {rows.length} of {PAGE_LIMIT * totalPages} records
          </Text>

          <Box overflowX="auto">
            {loading ? (
              <Flex justify="center" align="center" py={8}>
                <Spinner size="sm" mr={2} /> Loading...
              </Flex>
            ) : rows.length === 0 ? (
              <Flex justify="center" align="center" py={8}>
                <Text color={textColor}>No records</Text>
              </Flex>
            ) : (
              <TableVirtuoso
                data={rows}
                style={{ height: 'calc(100vh - 320px)' }}
                components={{
                  Table: ({ style, ...props }) => <Table {...props} style={{ ...style }} />,
                  TableHead: Thead,
                  TableRow: ({ item: row, ...props }) => <Tr {...props} _hover={{ bg: hoverBg }} />,
                  TableBody: React.forwardRef(({ ...props }, ref) => <Tbody {...props} ref={ref} />),
                  EmptyPlaceholder: () => (
                    <Tr>
                      <Td colSpan={9} textAlign="center" py={8} borderColor={borderColor}>
                        No records
                      </Td>
                    </Tr>
                  ),
                }}
                fixedHeaderContent={() => (
                  <Tr bg={gradientBg}>
                    <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                      <HStack spacing={2}>
                        <Checkbox
                          isChecked={selected.length === rows.length && rows.length > 0}
                          onChange={handleSelectAll}
                          colorScheme="whiteAlpha"
                        />
                        <Text color="white" fontSize="sm">Select</Text>
                      </HStack>
                    </Th>
                    <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                      <Flex justify="space-between" align="center">
                        <Text color="white">CVUE</Text>
                        <IconButton
                          icon={renderSortIcon('cvue')}
                          variant="ghost"
                          size="xs"
                          onClick={() => handleSort('cvue', sortDir === 'asc' ? 'desc' : 'asc')}
                          aria-label="Sort CVUE"
                        />
                      </Flex>
                    </Th>
                    <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                      <Flex justify="space-between" align="center">
                        <Text color="white">Student Info</Text>
                        <IconButton
                          icon={renderSortIcon('studentName')}
                          variant="ghost"
                          size="xs"
                          onClick={() => handleSort('studentName', sortDir === 'asc' ? 'desc' : 'asc')}
                          aria-label="Sort Student Name"
                        />
                      </Flex>
                    </Th>
                    <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                      <Flex justify="space-between" align="center">
                        <Text color="white">Batch</Text>
                        <HStack spacing={1}>
                          {renderFilterPopover('batch')}
                          <IconButton
                            icon={renderSortIcon('batch')}
                            variant="ghost"
                            size="xs"
                            onClick={() => handleSort('batch', sortDir === 'asc' ? 'desc' : 'asc')}
                            aria-label="Sort Batch"
                          />
                        </HStack>
                      </Flex>
                    </Th>
                    <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                      <Flex justify="space-between" align="center">
                        <Text color="white">RC Name</Text>
                        <HStack spacing={1}>
                          {renderFilterPopover('rcName')}
                          <IconButton
                            icon={renderSortIcon('rcName')}
                            variant="ghost"
                            size="xs"
                            onClick={() => handleSort('rcName', sortDir === 'asc' ? 'desc' : 'asc')}
                            aria-label="Sort RC Name"
                          />
                        </HStack>
                      </Flex>
                    </Th>
                    <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                      <Flex justify="space-between" align="center">
                        <Text color="white">Parent Email Ids</Text>
                        <IconButton
                          icon={renderSortIcon('fatherEmailId')}
                          variant="ghost"
                          size="xs"
                          onClick={() => handleSort('fatherEmailId', sortDir === 'asc' ? 'desc' : 'asc')}
                          aria-label="Sort Parent Emails"
                        />
                      </Flex>
                    </Th>
                    <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                      <Flex justify="space-between" align="center">
                        <Text color="white">Last Punch Date</Text>
                        <IconButton
                          icon={renderSortIcon('lastPunchDate')}
                          variant="ghost"
                          size="xs"
                          onClick={() => handleSort('lastPunchDate', sortDir === 'asc' ? 'desc' : 'asc')}
                          aria-label="Sort Last Punch Date"
                        />
                      </Flex>
                    </Th>
                    <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                      <Text color="white">IN-OUT</Text>
                    </Th>
                    <Th color="white" borderBottom="1px solid white">
                      <Flex justify="space-between" align="center">
                        <Text color="white">Email Status</Text>
                        <HStack spacing={1}>
                          {renderFilterPopover('emailStatus')}
                          <IconButton
                            icon={renderSortIcon('emailSuccess')}
                            variant="ghost"
                            size="xs"
                            onClick={() => handleSort('emailSuccess', sortDir === 'asc' ? 'desc' : 'asc')}
                            aria-label="Sort Email Status"
                          />
                        </HStack>
                      </Flex>
                    </Th>
                  </Tr>
                )}
                itemContent={(index, row) => (
                  <Tr key={row.id}>
                    <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                      <Checkbox isChecked={selected.includes(row.id)} onChange={() => toggleSelect(row.id)} />
                    </Td>
                    <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                      <Text fontFamily="mono" fontSize="sm" color={textColor}>{row.cvue || 'N/A'}</Text>
                    </Td>
                    <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                      <VStack align="start" spacing={1}>
                        <Text fontWeight="medium" color={textColor}>{row.studentName || 'N/A'}</Text>
                        <HStack spacing={2}>
                          <Text fontSize="sm" color={textColor}>{row.gender || 'N/A'}</Text>
                          <Text fontSize="sm" color="gray.400">•</Text>
                          <Text fontSize="sm" color={textColor}>{row.emailId || ''}</Text>
                        </HStack>
                      </VStack>
                    </Td>
                    <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                      <Text fontSize="sm" color={textColor}>{row.batch || 'N/A'}</Text>
                    </Td>
                    <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                      <Text fontSize="sm" color={textColor}>{row.rcName || 'N/A'}</Text>
                    </Td>
                    <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                      <VStack align="start" spacing={1}>
                        {row.fatherEmailId && <Text fontSize="sm" color={textColor}>Father: {row.fatherEmailId}</Text>}
                        {row.motherEmailId && <Text fontSize="sm" color={textColor}>Mother: {row.motherEmailId}</Text>}
                        {!row.fatherEmailId && !row.motherEmailId && <Text fontSize="sm" color={textColor}>N/A</Text>}
                      </VStack>
                    </Td>
                    <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                      <Text fontSize="sm" color={textColor}>{fmtDateShort(row.lastPunchDate)}</Text>
                    </Td>
                    <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor} bg="red.100">
                      <Text fontSize="sm" color="red.800">{row.inOut || '-'}</Text>
                    </Td>
                    <Td borderColor={borderColor}>
                      <VStack align="center" spacing={1}>
                        <Text fontSize="xs" color={textColor}>{row.emailSentAt ? fmtDateShort(row.emailSentAt) : 'Not sent'}</Text>
                        <Box w="10px" h="10px" borderRadius="full" bg={row.emailSuccess === 1 ? 'green.500' : row.emailSuccess === 0 ? 'red.500' : 'gray.300'} />
                      </VStack>
                    </Td>
                  </Tr>
                )}
              />
            )}
          </Box>
        </Box>
      </Card>

      {/* Progress modal */}
      <Modal isOpen={sending} onClose={() => {}}>
        <ModalOverlay />
        <ModalContent>
          <ModalHeader>Sending emails</ModalHeader>
          <ModalBody>
            <Text mb={2}>Sent: {progress.sent} / {progress.total}</Text>
            <Box maxH="200px" overflowY="auto">
              {progress.results.slice(-20).reverse().map((r, i) => (
                <Text key={i} fontSize="sm">{r.id} — {r.success ? 'OK' : `ERR: ${r.error}`}</Text>
              ))}
            </Box>
          </ModalBody>
          <ModalFooter>
            <Button onClick={() => setSending(false)} disabled={progress.sent < progress.total}>Close</Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </Box>
  );
}