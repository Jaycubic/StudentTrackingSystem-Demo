// components/NightoutTable.jsx
import React, { useEffect, useState, useRef } from 'react';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';
dayjs.extend(utc);
dayjs.extend(timezone);

import {
  Box, Table, Thead, Tbody, Tr, Th, Td, Checkbox, Button, Input, HStack,
  Modal, ModalOverlay, ModalContent, ModalHeader, ModalBody, ModalFooter, Spinner, Text, useToast,
  VStack, Badge, Select, Flex, Tooltip, IconButton, Card, useColorModeValue, Switch
} from '@chakra-ui/react';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  EnvelopeIcon,
  ArrowDownTrayIcon,
  UserIcon,
  CameraIcon
} from '@heroicons/react/24/outline';
import { nightoutService } from '../services/nightoutService';
import { autoSwitchService } from '../services/autoSwitchService';
import { io } from 'socket.io-client';
import ChatbotModal from '../components/ChatbotModal';

const API_WS = process.env.REACT_APP_WS_BASE || 'https://studenttracking.in:5173';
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


export default function NightoutTable() {
  const user = JSON.parse(localStorage.getItem('user'));
  const [rows, setRows] = useState([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [selected, setSelected] = useState([]);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [batchFilter, setBatchFilter] = useState('');
  const [rcFilter, setRcFilter] = useState('');
  const [emailStatus, setEmailStatus] = useState('');
  const [batches, setBatches] = useState([]);
  const [rcs, setRcs] = useState([]);
  const [sending, setSending] = useState(false);
  const [progress, setProgress] = useState({ sent: 0, total: 0, results: [] });
  const [switchStatus, setSwitchStatus] = useState(false);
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
  }, [page, debouncedSearch, batchFilter, rcFilter, emailStatus]);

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
      // Update the specific row in real-time
      setRows(prevRows =>
        prevRows.map(row =>
          row.id === payload.id
            ? {
              ...row,
              emailSuccess: payload.success ? 1 : 0,
              emailSentAt: payload.success
                ? payload.sentAt
                : (row.emailSentAt || dayjs().tz('Asia/Kolkata').format('YYYY-MM-DD HH:mm:ss'))
            }
            : row
        )
      );

      // also update progress if sending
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

    socketRef.current.on('autoNightoutSwitchToggled', (payload) => {
      setSwitchStatus(payload.status);
    });

    socketRef.current.on('disconnect', (reason) => {
      if (process.env.NODE_ENV !== 'production') console.warn('Socket disconnected:', reason);
    });

    socketRef.current.on('autoNightoutFinished', () => {
      toast({ title: 'Auto nightout emails finished', status: 'success', duration: 2000 });
      fetchPage();
    });

    return () => {
      try { socketRef.current.disconnect(); } catch (e) { }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sending]);

  async function fetchPage() {
    setLoading(true);
    try {
      const resp = await nightoutService.getLogs(page, PAGE_LIMIT, debouncedSearch, batchFilter, rcFilter, emailStatus);
      setRows(resp.data || []);
      setTotalPages(resp.totalPages || 1);

      // populate batch filter dropdown if empty (first load)
      if (batches.length === 0) {
        const uniq = Array.from(new Set((resp.data || []).map(r => r.batch).filter(Boolean))).sort();
        setBatches(uniq);
      }

      // populate rc filter dropdown if empty (first load)
      if (rcs.length === 0) {
        const uniq = Array.from(new Set((resp.data || []).map(r => r.rcName).filter(Boolean))).sort();
        setRcs(uniq);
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
    }).catch(err => {
      toast({ title: 'Failed to toggle', description: err.message, status: 'error' });
    });
  }

  return (
    <>
      <Box p={8}>
        <Card bg={cardBg} boxShadow="sm" borderRadius="lg" overflow="hidden">
          <Box px={6} py={4}>
            <Flex justify="space-between" align="center" mb={4}>
              <Box>
                <Text fontSize="2xl" fontWeight="bold" color="gray.700">Night-out Logs</Text>
                <Text color="gray.500" fontSize="sm">Flagged students whose return date is past and are currently OUT / NO PUNCH</Text>
              </Box>
              <HStack spacing={3}>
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
                <VStack align="center" spacing={1}>
                  <Text fontSize="xs" color="gray.500">Email Assistant</Text>
                  <Switch isChecked={switchStatus} onChange={handleToggleSwitch} />
                </VStack>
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
              <Select placeholder="Filter by Email Status" value={emailStatus} onChange={e => { setEmailStatus(e.target.value); setPage(1); }} maxW="180px">
                <option value=''>All</option>
                <option value='success'>Successful</option>
                <option value='failed'>Failed</option>
                <option value='notsent'>Not Sent</option>
              </Select>
              <Select placeholder="Filter by RC" value={rcFilter} onChange={e => { setRcFilter(e.target.value); setPage(1); }} maxW="240px">
                <option value=''>All</option>
                {rcs.map(rc => <option key={rc} value={rc}>{rc}</option>)}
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
                    <Th color="white" borderColor="white">RC Name</Th>
                    <Th color="white" borderColor="white">Parent Email Ids</Th>
                    <Th color="white" borderColor="white">Last Punch Date</Th>
                    <Th color="white" borderColor="white">IN-OUT</Th>
                    <Th color="white" borderColor="white">Email Status</Th>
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
                            <Text fontSize="sm" color="gray.500">{row.gender || 'N/A'}</Text>
                            <Text fontSize="sm" color="gray.400">•</Text>
                            <Text fontSize="sm" color="gray.500">{row.emailId || ''}</Text>
                          </HStack>
                        </VStack>
                      </Td>

                      <Td><Text fontSize="sm" color="gray.700">{row.batch || 'N/A'}</Text></Td>
                      <Td><Text fontSize="sm" color="gray.700">{row.rcName || 'N/A'}</Text></Td>
                      <Td>
                        <VStack align="start" spacing={1}>
                          {row.fatherEmailId && <Text fontSize="sm" color="gray.700">Father: {row.fatherEmailId}</Text>}
                          {row.motherEmailId && <Text fontSize="sm" color="gray.700">Mother: {row.motherEmailId}</Text>}
                          {!row.fatherEmailId && !row.motherEmailId && <Text fontSize="sm" color="gray.700">N/A</Text>}
                        </VStack>
                      </Td>
                      <Td><Text fontSize="sm">{fmtDateShort(row.lastPunchDate)}</Text></Td>
                      <Td bg="red.100"><Text fontSize="sm" color="red.800">{row.inOut || '-'}</Text></Td>
                      <Td>
                        <VStack align="center" spacing={1}>
                          <Text fontSize="xs" color="gray.600">{row.emailSentAt ? fmtDateShort(row.emailSentAt) : 'Not sent'}</Text>
                          <Box w="10px" h="10px" borderRadius="full" bg={row.emailSuccess === 1 ? 'green.500' : row.emailSuccess === 0 ? 'red.500' : 'gray.300'} />
                        </VStack>
                      </Td>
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
        <Modal isOpen={sending} onClose={() => { }}>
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

      </Box >
      <ChatbotModal userId={user?.id} />
    </>
  );
}