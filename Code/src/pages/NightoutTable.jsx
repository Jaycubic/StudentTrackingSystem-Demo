// components/NightoutTable.jsx
import React, { useEffect, useState, useRef } from 'react';
import {
  Box, Table, Thead, Tbody, Tr, Th, Td, Checkbox, Button, Input, HStack,
  Modal, ModalOverlay, ModalContent, ModalHeader, ModalBody, ModalFooter, Spinner, Text, useToast,
  VStack, Badge, Select, Flex, Tooltip, IconButton, Card, useColorModeValue
} from '@chakra-ui/react';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  UserIcon,
  CameraIcon,
  ArrowDownTrayIcon
} from '@heroicons/react/24/outline';
import { nightoutService } from '../services/nightoutService';
import { io } from 'socket.io-client';
import { format } from 'date-fns';

const API_WS = process.env.REACT_APP_WS_BASE || 'https://studenttracking.in:5173';
const PAGE_LIMIT = 20;

function fmtDateShort(d) {
  if (!d) return 'N/A';
  try {
    const dt = new Date(d);
    if (isNaN(dt.getTime())) return d;
    return format(dt, 'dd MMM yyyy HH:mm');
  } catch {
    return d;
  }
}

export default function NightoutTable() {
  const [rows, setRows] = useState([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [selected, setSelected] = useState([]);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [batchFilter, setBatchFilter] = useState('');
  const [genderFilter, setGenderFilter] = useState('');
  const [batches, setBatches] = useState([]);
  const [sending, setSending] = useState(false);
  const [progress, setProgress] = useState({ sent: 0, total: 0, results: [] });
  const toast = useToast();
  const socketRef = useRef(null);

  // UI colors and card background like your screenshot
  const cardBg = useColorModeValue('white', 'gray.800');
  const gradientBg = 'linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)';

  // debounce search input so typing auto-triggers fetch after delay
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 350);
    return () => clearTimeout(t);
  }, [search]);

  // fetch whenever page, debounced search or filters change
  useEffect(() => {
    fetchPage();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, debouncedSearch, batchFilter, genderFilter]);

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
      fetchPage();
    });

    socketRef.current.on('disconnect', (reason) => {
      if (process.env.NODE_ENV !== 'production') console.warn('Socket disconnected:', reason);
    });

    return () => {
      try { socketRef.current.disconnect(); } catch (e) {}
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function fetchPage() {
    setLoading(true);
    try {
      const resp = await nightoutService.getLogs(page, PAGE_LIMIT, debouncedSearch, batchFilter, genderFilter);
      setRows(resp.data || []);
      setTotalPages(resp.totalPages || 1);

      // populate batch filter dropdown if empty (first load)
      if (batches.length === 0) {
        const uniq = Array.from(new Set((resp.data || []).map(r => r.batch).filter(Boolean))).sort();
        setBatches(uniq);
      }
    } catch (err) {
      toast({ title: 'Error loading logs', description: (err?.message || JSON.stringify(err)), status: 'error', duration: 4000 });
    } finally {
      setLoading(false);
    }
  }

  function toggleSelect(id) {
    setSelected(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
  }

  function handleSelectAll() {
    if (selected.length === rows.length) setSelected([]);
    else setSelected(rows.map(r => r.id));
  }

  function handleSelectFirstFive() {
    const firstFive = rows.slice(0, 5).map(r => r.id);
    const allSelected = firstFive.every(id => selected.includes(id));
    if (allSelected) setSelected(selected.filter(id => !firstFive.includes(id)));
    else setSelected([...new Set([...selected, ...firstFive])]);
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

  return (
    <Box p={8}>
      <Card bg={cardBg} boxShadow="sm" borderRadius="lg" overflow="hidden">
        <Box px={6} py={4}>
          <Flex justify="space-between" align="center" mb={4}>
            <Box>
              <Text fontSize="2xl" fontWeight="bold" color="gray.700">Night-out Logs</Text>
              <Text color="gray.500" fontSize="sm">Flagged students whose return date is past and are currently OUT / NO PUNCH</Text>
            </Box>
            <HStack spacing={3}>
              <Button colorScheme="green" onClick={handleSendEmails} isDisabled={selected.length === 0 || sending}>
                {sending ? `Sending (${progress.sent}/${progress.total})` : 'Send Email'}
              </Button>
            </HStack>
          </Flex>

          <HStack spacing={4} mb={4}>
            <Input
              placeholder="Search by name / cvue / batch / email"
              value={search}
              onChange={e => { setSearch(e.target.value); setPage(1); }}
              maxW="420px"
            />
            <Select placeholder="Filter by Batch" value={batchFilter} onChange={e => { setBatchFilter(e.target.value); setPage(1); }} maxW="240px">
              <option value=''>All</option>
              {batches.map(b => <option key={b} value={b}>{b}</option>)}
            </Select>
            <Select placeholder="Filter by Gender" value={genderFilter} onChange={e => { setGenderFilter(e.target.value); setPage(1); }} maxW="180px">
              <option value=''>All</option>
              <option value='Male'>Male</option>
              <option value='Female'>Female</option>
            </Select>

            {/* Keep small control buttons (no separate Search button) */}
            <Button onClick={handleSelectAll} size="sm">All</Button>
            <Button onClick={handleSelectFirstFive} size="sm">First 5</Button>
          </HStack>

          <Box overflowX="auto" maxHeight="calc(100vh - 320px)">
            <Table>
              <Thead position="sticky" top={0} zIndex={1}>
                <Tr bg={gradientBg}>
                  <Th color="white" borderColor="white">
                    <HStack spacing={2}>
                      <Checkbox
                        isChecked={selected.length === rows.length && rows.length > 0}
                        onChange={handleSelectAll}
                        color="white"
                      />
                    </HStack>
                  </Th>
                  <Th color="white" borderColor="white">CVUE</Th>
                  <Th color="white" borderColor="white">Student Info</Th>
                  <Th color="white" borderColor="white">Batch</Th>
                  <Th color="white" borderColor="white">Departure Date</Th>
                  <Th color="white" borderColor="white">Return Date</Th>
                  <Th color="white" borderColor="white">Purpose Of The Visit</Th>
                  <Th color="white" borderColor="white">Last Punch Date</Th>
                  <Th color="white" borderColor="white">IN-OUT</Th>
                </Tr>
              </Thead>

              <Tbody>
                {loading ? (
                  <Tr>
                    <Td colSpan={9} textAlign="center" py={8}>
                      <Spinner size="sm" mr={2} /> Loading...
                    </Td>
                  </Tr>
                ) : rows.length === 0 ? (
                  <Tr>
                    <Td colSpan={9} textAlign="center" py={8}>No records</Td>
                  </Tr>
                ) : rows.map(row => (
                  <Tr key={row.id} _hover={{ bg: 'gray.50' }}>
                    <Td>
                      <Checkbox isChecked={selected.includes(row.id)} onChange={() => toggleSelect(row.id)} />
                    </Td>

                    <Td>
                      <Text fontFamily="mono" fontSize="sm">{row.cvue || 'N/A'}</Text>
                    </Td>

                    <Td>
                      <VStack align="start" spacing={1}>
                        <Text fontWeight="medium">{row.studentName || 'N/A'}</Text>
                        <HStack spacing={2}>
                          <Badge colorScheme="teal" variant="subtle">{row.inOut || 'N/A'}</Badge>
                          <Text fontSize="sm" color="gray.500">{row.gender || 'N/A'}</Text>
                          <Text fontSize="sm" color="gray.400">•</Text>
                          <Text fontSize="sm" color="gray.500">{row.rcEmail || ''}</Text>
                        </HStack>
                      </VStack>
                    </Td>

                    <Td><Text fontSize="sm" color="gray.700">{row.batch || 'N/A'}</Text></Td>
                    <Td><Text fontSize="sm" color="gray.700">{row.departureDate || 'N/A'}</Text></Td>
                    <Td><Text fontSize="sm" color="gray.700">{row.returnDate || 'N/A'}</Text></Td>
                    <Td maxW="300px" whiteSpace="normal"><Text fontSize="sm">{row.purposeOfTheVisit || '-'}</Text></Td>
                    <Td><Text fontSize="sm">{fmtDateShort(row.lastPunchDate)}</Text></Td>
                    <Td><Text fontSize="sm">{row.inOut || '-'}</Text></Td>
                  </Tr>
                ))}
              </Tbody>
            </Table>
          </Box>

          <Flex justify="space-between" align="center" mt={4}>
            <Button
              leftIcon={<ChevronLeftIcon className="h-5 w-5" />}
              onClick={() => setPage(p => Math.max(1, p - 1))}
              isDisabled={page === 1}
            >
              Previous
            </Button>

            <Text>Page {page} of {totalPages}</Text>

            <Button
              rightIcon={<ChevronRightIcon className="h-5 w-5" />}
              onClick={() => setPage(p => Math.min(totalPages, p + 1))}
              isDisabled={page === totalPages}
            >
              Next
            </Button>
          </Flex>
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
