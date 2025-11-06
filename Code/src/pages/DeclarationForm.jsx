// src/pages/WellbeingDeclarations.jsx
import React, { useEffect, useState } from 'react';
import {
  Box, Table, Thead, Tbody, Tr, Th, Td,
  IconButton, VStack, useToast, Spinner,
  Flex, Text, Card, Button, Modal, ModalOverlay,
  ModalContent, ModalHeader, ModalCloseButton,
  ModalBody, ModalFooter, FormControl, FormLabel,
  Input, Checkbox, Image, Select, HStack, Stack,
  useColorModeValue, InputGroup, InputLeftElement,
  useBreakpointValue, Skeleton,
} from '@chakra-ui/react';
import {
  PencilSquareIcon,
  TrashIcon,
  EyeIcon,
  DocumentArrowDownIcon,
  MagnifyingGlassIcon,
} from '@heroicons/react/24/outline';
import { TableVirtuoso } from 'react-virtuoso';
import * as XLSX from 'xlsx';
import { saveAs } from 'file-saver';
import wellbeingService from '../services/wellbeingService';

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
    {[...Array(7)].map((_, i) => (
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
      <Skeleton height="60px" width="60px" borderRadius="full" />
      <Skeleton height="14px" width="40%" />
      <HStack spacing={2}>
        <Skeleton height="32px" width="32px" borderRadius="full" />
        <Skeleton height="32px" width="32px" borderRadius="full" />
        <Skeleton height="32px" width="32px" borderRadius="full" />
      </HStack>
    </VStack>
  </Card>
);

export default function WellbeingDeclarations() {
  const [data, setData] = useState([]);
  const [filtered, setFiltered] = useState([]);
  const [programs, setPrograms] = useState([]);
  const [loading, setLoading] = useState(true);
  const [viewItem, setViewItem] = useState(null);
  const [editItem, setEditItem] = useState(null);
  const [form, setForm] = useState({});
  const [searchTerm, setSearchTerm] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [programFilter, setProgramFilter] = useState('');
  const toast = useToast();
  const displayMode = useBreakpointValue({ base: 'mobile', md: 'desktop' });
  const bgColor = useColorModeValue('white','gray.800');
  const textColor = useColorModeValue('gray.600', 'gray.300');
  const borderColor = useColorModeValue('gray.200', 'gray.600');
  const titleColor = useColorModeValue('gray.700', 'white');
  const hoverBg = useColorModeValue('gray.50', 'gray.700');
  const gradientBg = 'linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)';
  const ATTACH_BASE = 'https://studenttracking.in:5173/api/wellbeing-form/attachments';

  // fetch & init
  const fetchAll = async () => {
    setLoading(true);
    try {
      const all = await wellbeingService.getAll();
      setData(all);
      setFiltered(all);
      setPrograms(Array.from(new Set(all.map(d => d.program))));
    } catch (e) {
      toast({ title:'Error', description:e.message, status:'error' });
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { fetchAll(); }, []);

  // debounced search
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearchTerm(searchInput);
    }, 500);
    return () => clearTimeout(timer);
  }, [searchInput]);

  // filtering
  useEffect(() => {
    let temp = data;
    if (searchTerm) {
      const term = searchTerm.toLowerCase();
      temp = temp.filter(d =>
        d.fullName.toLowerCase().includes(term) ||
        d.studentId.toLowerCase().includes(term) ||
        d.email.toLowerCase().includes(term)
      );
    }
    if (programFilter) {
      temp = temp.filter(d => d.program === programFilter);
    }
    setFiltered(temp);
  }, [searchTerm, programFilter, data]);

  const getConcerns = (d) => {
    const concerns = [];
    if (d.psychologicalConcerns_yes) concerns.push('Psych Concerns');
    if (d.consultedPsychotherapist_yes) concerns.push('Consulted');
    if (d.currentTreatment_yes) concerns.push('Treatment');
    if (d.wantsCounsellingServices_yes) concerns.push('Wants Counselling');
    if (d.learningChallenges_yes) concerns.push('Learning Challenges');
    return concerns.join(', ');
  };

  const openEdit = i => { setEditItem(i); setForm({ ...i }); };
  const closeEdit = () => setEditItem(null);
  const handleUpdate = async () => {
    try {
      await wellbeingService.update(editItem.id, form);
      toast({ title:'Updated', status:'success' });
      closeEdit();
      fetchAll();
    } catch (e) {
      toast({ title:'Error', description:e.message, status:'error' });
    }
  };
  const handleDelete = async id => {
    if (!window.confirm('Delete this record?')) return;
    try {
      await wellbeingService.delete(id);
      toast({ title:'Deleted', status:'success' });
      fetchAll();
    } catch (e) {
      toast({ title:'Error', description:e.message, status:'error' });
    }
  };
  const openView = i => setViewItem(i);
  const closeView = () => setViewItem(null);

  const exportToExcel = () => {
    const sheet = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, sheet, 'Declarations');
    const wbout = XLSX.write(wb, { bookType:'xlsx', type:'array' });
    saveAs(new Blob([wbout],{type:'application/octet-stream'}), 'wellbeing_declarations.xlsx');
  };

  if (loading) {
    return (
      <Box p={8}>
        <Card variant="outline" bg={bgColor} overflow="hidden">
          <Box px={6} py={4}>
            <Flex justify="space-between" align="center" mb={4}>
              <Box>
                <Skeleton height="32px" width="280px" mb={2} />
                <Skeleton height="20px" width="200px" />
              </Box>
              <Skeleton height="40px" width="150px" borderRadius="md" />
            </Flex>
            <HStack spacing={4} mb={4}>
              <Skeleton height="40px" flex="1" maxW="300px" />
              <Skeleton height="40px" width="200px" borderRadius="md" />
            </HStack>
            <Skeleton height="20px" width="180px" />
          </Box>
          <Box overflowX="auto">
            <Table>
              <Thead>
                <Tr bg={gradientBg}>
                  {[...Array(7)].map((_, i) => (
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
                Wellbeing Declarations
              </Text>
            </Box>
            <Button
              leftIcon={<DocumentArrowDownIcon className="h-5 w-5"/>}
              colorScheme="blue"
              onClick={exportToExcel}
            >
              Export to Excel
            </Button>
          </Flex>

          {/* Controls */}
          <HStack spacing={4} mb={4}>
            <InputGroup maxW="300px">
              <InputLeftElement pointerEvents="none">
                <MagnifyingGlassIcon className="h-5 w-5 text-gray.400" />
              </InputLeftElement>
              <Input
                placeholder="Search by name, ID or email..."
                value={searchInput}
                onChange={e => setSearchInput(e.target.value)}
              />
            </InputGroup>
            <Select
              placeholder="Filter by Program"
              value={programFilter}
              onChange={e => setProgramFilter(e.target.value)}
              maxW="200px"
            >
              {programs.map(p => <option key={p} value={p}>{p}</option>)}
            </Select>
          </HStack>

          <Text color={textColor} fontSize="sm" mb={4}>
            Showing {filtered.length} of {data.length} records
          </Text>
        </Box>

        {/* Table */}
        <Box>
          {displayMode === 'desktop' ? (
            <Box overflowX="auto">
              <TableVirtuoso
                data={filtered}
                style={{ height: 'calc(100vh - 300px)' }}
                components={{
                  Table: ({ style, ...props }) => <Table {...props} style={{ ...style }} />,
                  TableHead: Thead,
                  TableRow: ({ item: record, ...props }) => <Tr {...props} _hover={{ bg: hoverBg }} />,
                  TableBody: React.forwardRef(({ ...props }, ref) => <Tbody {...props} ref={ref} />),
                  EmptyPlaceholder: () => (
                    <Tr>
                      <Td colSpan={7} textAlign="center" py={8} borderColor={borderColor}>
                        <Text color={textColor}>No records found</Text>
                      </Td>
                    </Tr>
                  ),
                }}
                fixedHeaderContent={() => (
                  <Tr bg={gradientBg}>
                    <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                      <Text color="white">ID</Text>
                    </Th>
                    <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                      <Text color="white">Student</Text>
                    </Th>
                    <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                      <Text color="white">Program</Text>
                    </Th>
                    <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                      <Text color="white">Concerns</Text>
                    </Th>
                    <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                      <Text color="white">Signature</Text>
                    </Th>
                    <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">
                      <Text color="white">Submitted At</Text>
                    </Th>
                    <Th color="white" borderBottom="1px solid white">Actions</Th>
                  </Tr>
                )}
                itemContent={(index, d) => (
                  <>
                    <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                      <Text fontSize="sm" color={textColor}>{d.submissionId}</Text>
                    </Td>
                    <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                      <VStack align="start">
                        <Text fontSize="sm" fontWeight="bold" color={textColor}>{d.fullName}</Text>
                        <Text fontSize="sm" color={textColor}>{d.studentId}</Text>
                      </VStack>
                    </Td>
                    <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                      <Text fontSize="sm" color={textColor}>{d.program}</Text>
                    </Td>
                    <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                      <Text fontSize="sm" color={textColor}>{getConcerns(d)}</Text>
                    </Td>
                    <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                      <Image
                        boxSize="60px"
                        objectFit="cover"
                        src={d.signature}
                        alt="signature"
                        fallbackSrc="https://via.placeholder.com/60"
                      />
                    </Td>
                    <Td borderColor={borderColor} borderRight="1px solid" borderRightColor={borderColor}>
                      <Text fontSize="sm" color={textColor}>{new Date(d.submittedAt).toLocaleString()}</Text>
                    </Td>
                    <Td borderColor={borderColor}>
                      <HStack spacing={1}>
                        <IconButton
                          icon={<EyeIcon className="h-5 w-5"/>}
                          size="sm"
                          onClick={() => openView(d)}
                          aria-label="View"
                        />
                        <IconButton
                          icon={<PencilSquareIcon className="h-5 w-5"/>}
                          size="sm"
                          onClick={() => openEdit(d)}
                          aria-label="Edit"
                        />
                        <IconButton
                          icon={<TrashIcon className="h-5 w-5"/>}
                          size="sm"
                          colorScheme="red"
                          onClick={() => handleDelete(d.id)}
                          aria-label="Delete"
                        />
                      </HStack>
                    </Td>
                  </>
                )}
              />
            </Box>
          ) : (
            <Stack spacing={4} px={4} py={2}>
              {filtered.length === 0 ? (
                <Text color={textColor}>No records found</Text>
              ) : (
                filtered.map(d => (
                  <Card key={d.id} bg={bgColor} w="100%" p={4}>
                    <Stack direction="column" align="start" spacing={2}>
                      <Text fontSize="sm" color={textColor}>Submission ID: {d.submissionId}</Text>
                      <Text fontSize="sm" color={textColor}>
                        Student: <Text fontWeight="bold" as="span">{d.fullName}</Text> ({d.studentId})
                      </Text>
                      <Text fontSize="sm" color={textColor}>Program: {d.program}</Text>
                      <Text fontSize="sm" color={textColor}>Concerns: {getConcerns(d)}</Text>
                      <Box>
                        <Text fontSize="sm" color={textColor} mb={1}>Signature:</Text>
                        <Image
                          boxSize="100px"
                          objectFit="cover"
                          src={d.signature}
                          alt="signature"
                          fallbackSrc="https://via.placeholder.com/100"
                        />
                      </Box>
                      <Text fontSize="sm" color={textColor}>Submitted: {new Date(d.submittedAt).toLocaleString()}</Text>
                      <HStack spacing={1}>
                        <IconButton
                          icon={<EyeIcon className="h-5 w-5"/>}
                          size="sm"
                          onClick={() => openView(d)}
                          aria-label="View"
                        />
                        <IconButton
                          icon={<PencilSquareIcon className="h-5 w-5"/>}
                          size="sm"
                          onClick={() => openEdit(d)}
                          aria-label="Edit"
                        />
                        <IconButton
                          icon={<TrashIcon className="h-5 w-5"/>}
                          size="sm"
                          colorScheme="red"
                          onClick={() => handleDelete(d.id)}
                          aria-label="Delete"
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

      {/* View Modal */}
      <Modal isOpen={!!viewItem} onClose={closeView} size="xl" scrollBehavior="inside">
        <ModalOverlay />
        <ModalContent>
          <ModalHeader>Full Declaration Report</ModalHeader>
          <ModalCloseButton />
          <ModalBody>
            {viewItem && (
              <Table variant="simple" size="sm" mb={4}>
                <Thead bg={gradientBg}>
                  <Tr>
                    <Th color="white">Field</Th>
                    <Th color="white">Value</Th>
                  </Tr>
                </Thead>
                <Tbody>
                  {Object.entries(viewItem).map(([key, val]) => (
                    <Tr key={key}>
                      <Td fontWeight="bold">{key}</Td>
                      <Td>
                        {key === 'supportingDocuments' && val
                          ? val.split(',').map(fn => (
                              <Box key={fn}>
                                <a
                                  href={`${ATTACH_BASE}/${fn}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                >
                                  {fn}
                                </a>
                              </Box>
                            ))
                          : String(val)
                        }
                      </Td>
                    </Tr>
                  ))}
                </Tbody>
              </Table>
            )}
          </ModalBody>
          <ModalFooter>
            <Button onClick={closeView}>Close</Button>
          </ModalFooter>
        </ModalContent>
      </Modal>

      {/* Edit Modal */}
      <Modal isOpen={!!editItem} onClose={closeEdit} size="lg">
        <ModalOverlay />
        <ModalContent>
          <ModalHeader>Edit Declaration</ModalHeader>
          <ModalCloseButton />
          <ModalBody>
            {editItem && (
              <VStack spacing={4}>
                <FormControl>
                  <FormLabel>Full Name</FormLabel>
                  <Input
                    value={form.fullName}
                    onChange={e => setForm({ ...form, fullName: e.target.value })}
                  />
                </FormControl>
                <FormControl>
                  <FormLabel>Program</FormLabel>
                  <Input
                    value={form.program}
                    onChange={e => setForm({ ...form, program: e.target.value })}
                  />
                </FormControl>
                <FormControl>
                  <Checkbox
                    isChecked={form.psychologicalConcerns_yes}
                    onChange={e => setForm({
                      ...form,
                      psychologicalConcerns_yes: e.target.checked,
                      psychologicalConcerns_no: !e.target.checked
                    })}
                  >
                    Psychological Concerns
                  </Checkbox>
                </FormControl>
                <FormControl>
                  <FormLabel>Parent Name</FormLabel>
                  <Input
                    value={form.parentName}
                    onChange={e => setForm({ ...form, parentName: e.target.value })}
                  />
                </FormControl>
                <FormControl>
                  <FormLabel>Parent Contact</FormLabel>
                  <Input
                    value={form.parentContact}
                    onChange={e => setForm({ ...form, parentContact: e.target.value })}
                  />
                </FormControl>
                <FormControl>
                  <FormLabel>Parent Email</FormLabel>
                  <Input
                    value={form.parentEmail}
                    onChange={e => setForm({ ...form, parentEmail: e.target.value })}
                  />
                </FormControl>
              </VStack>
            )}
          </ModalBody>
          <ModalFooter>
            <Button onClick={closeEdit} mr={3}>Cancel</Button>
            <Button colorScheme="blue" onClick={handleUpdate}>Save</Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </Box>
  );
}